/**
 * The ways an upload can go wrong part-way, and what must still be true:
 * nothing the user did is lost, and one problem never holds up the rest.
 */
import { describe, expect, it, vi } from "vitest";
import {
  addCreate,
  addUpdate,
  classifyError,
  nextBatch,
  type OpResult,
  type OutboxOp,
} from "@/lib/offline/outbox";
import { SYNC_AUTH_ERROR } from "@/lib/offline/sync-rules";
import {
  LOCK_RECHECK_MS,
  SyncEngine,
  localLocks,
  type SyncEngineOptions,
  type SyncTransport,
  type WireOp,
} from "@/lib/offline/sync-engine";

function memoryStorage() {
  const storage = {
    ops: [] as OutboxOp[],
    readOps: async () => storage.ops,
    writeOps: async (_previous: OutboxOp[], next: OutboxOp[]) => {
      storage.ops = next;
    },
  };
  return storage;
}

function solve(clientSolveId: string) {
  return {
    clientSolveId,
    sessionId: "session-1",
    event: "333",
    scramble: "R U",
    time: 9000,
    penalty: "none" as const,
    solvedAt: 1,
  };
}

const undo = (id: string) => ({ kind: "trainer.undo" as const, clientReviewId: id });

/** Behaves like convex/solveSync.ts: a repeated create changes nothing. */
function solveServer() {
  const rows = new Map<string, Record<string, unknown>>();
  const apply = (ops: WireOp[]): OpResult[] =>
    ops.map((op) => {
      if (op.kind === "create") {
        if (rows.has(op.clientSolveId)) return { opId: op.opId, status: "duplicate" };
        rows.set(op.clientSolveId, { penalty: op.penalty });
        return { opId: op.opId, status: "applied" };
      }
      if (op.kind !== "update" && op.kind !== "delete") {
        return { opId: op.opId, status: "applied" };
      }
      const row = rows.get(op.target.clientSolveId!);
      if (!row) return { opId: op.opId, status: "gone" };
      if (op.kind === "delete") rows.delete(op.target.clientSolveId!);
      else Object.assign(row, { penalty: op.penalty });
      return { opId: op.opId, status: "applied" };
    });
  return { rows, apply };
}

function clock() {
  const pending: Array<{ fn: () => void; ms: number }> = [];
  return {
    pending,
    setTimer: (fn: () => void, ms: number) => {
      const entry = { fn, ms };
      pending.push(entry);
      return entry;
    },
    clearTimer: (handle: unknown) => {
      const i = pending.indexOf(handle as (typeof pending)[number]);
      if (i !== -1) pending.splice(i, 1);
    },
    async fire() {
      pending.shift()?.fn();
      await flush();
    },
  };
}

async function flush() {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

function makeEngine(transport: SyncTransport, options: Partial<SyncEngineOptions> = {}) {
  const storage = memoryStorage();
  const time = clock();
  const engine = new SyncEngine({
    storage,
    transport,
    setTimer: time.setTimer,
    clearTimer: time.clearTimer,
    random: () => 1,
    ...options,
  });
  return { engine, storage: (options.storage as typeof storage) ?? storage, time };
}

const online = { connected: true, authenticated: true };

describe("an upload whose answer never arrived", () => {
  async function lostAnswer() {
    const server = solveServer();
    let lose = true;
    const setup = makeEngine(async (ops) => {
      const results = server.apply(ops);
      if (lose) throw new Error("Connection lost");
      return results;
    });
    await setup.engine.reload();
    await setup.engine.recordCreate(solve("aaaaaaaa"));
    setup.engine.setConnectivity(online);
    await flush();
    lose = false;
    return { ...setup, server };
  }

  it("keeps a penalty added afterwards", async () => {
    const { engine, storage, time, server } = await lostAnswer();
    await engine.recordUpdate({ clientSolveId: "aaaaaaaa" }, { penalty: "+2" });
    await time.fire();
    expect(server.rows.get("aaaaaaaa")).toEqual({ penalty: "+2" });
    expect(storage.ops).toEqual([]);
  });

  it("still deletes the solve from the server", async () => {
    const { engine, storage, time, server } = await lostAnswer();
    await engine.recordDelete({ clientSolveId: "aaaaaaaa" });
    await time.fire();
    expect(server.rows.size).toBe(0);
    expect(storage.ops).toEqual([]);
  });
});

describe("trouble with one kind of change", () => {
  it("doesn't hold up the other", async () => {
    const server = solveServer();
    const { engine, storage } = makeEngine(async (ops, lane) => {
      if (lane === "trainer") throw new Error("Server Error");
      return server.apply(ops);
    });
    await engine.reload();
    await engine.recordTrainer(undo("review-1"));
    await engine.recordCreate(solve("aaaaaaaa"));
    engine.setConnectivity(online);
    await flush();
    expect(server.rows.has("aaaaaaaa")).toBe(true);
    expect(storage.ops.map((op) => op.kind)).toEqual(["trainer.undo"]);

    // Still true for solves recorded while the trainer waits to retry.
    await engine.recordCreate(solve("bbbbbbbb"));
    await flush();
    expect(server.rows.has("bbbbbbbb")).toBe(true);
    expect(engine.getState().status).toBe("retrying");
  });

  it("never mixes solves and practice in one batch", () => {
    const ops = addUpdate(addCreate([], solve("aaaaaaaa")), { solveId: "s" }, { time: 1 });
    const mixed = [
      ...ops,
      { ...undo("review-1"), opId: "t", seq: 9, createdAt: 1 } as OutboxOp,
    ];
    expect(nextBatch(mixed, 10).map((op) => op.kind)).toEqual(["create", "update"]);
    expect(nextBatch(mixed, 10, "trainer").map((op) => op.kind)).toEqual(["trainer.undo"]);
  });
});

describe("an operation the server can't process", () => {
  it("is set aside as failed, and everything else uploads", async () => {
    const server = solveServer();
    const { engine, storage, time } = makeEngine(async (ops) => {
      if (ops.some((op) => op.kind === "create" && op.clientSolveId === "poisoned")) {
        throw new Error("Server Error");
      }
      return server.apply(ops);
    });
    await engine.reload();
    const ids = Array.from({ length: 20 }, (_, i) => `solve-${String(i).padStart(3, "0")}`);
    for (const id of ids.slice(0, 7)) await engine.recordCreate(solve(id));
    await engine.recordCreate(solve("poisoned"));
    for (const id of ids.slice(7)) await engine.recordCreate(solve(id));
    engine.setConnectivity(online);
    await flush();
    await time.fire();
    await time.fire();

    expect([...server.rows.keys()].sort()).toEqual(ids);
    expect(storage.ops).toHaveLength(1);
    expect(storage.ops[0]).toMatchObject({ clientSolveId: "poisoned" });
    expect(storage.ops[0].failed?.reason).toBeTruthy();
    expect(engine.getState().summary).toMatchObject({ pending: 0, failed: 1 });
  });

  it("is never blamed for an outage", async () => {
    const transport = vi.fn<SyncTransport>(async () => {
      throw new Error("Server Error");
    });
    const { engine, time } = makeEngine(transport);
    await engine.reload();
    await engine.recordCreate(solve("aaaaaaaa"));
    await engine.recordCreate(solve("bbbbbbbb"));
    engine.setConnectivity(online);
    await flush();
    for (let i = 0; i < 12; i++) await time.fire();
    expect(engine.getState().summary).toMatchObject({ pending: 2, failed: 0 });
    // Backs off rather than hammering a server that is down.
    expect(time.pending).toHaveLength(1);
    expect(time.pending[0].ms).toBeGreaterThan(60_000);
  });

  it("keeps later edits to a refused solve with it", () => {
    const [create] = addCreate([], solve("aaaaaaaa"));
    const edit = {
      kind: "update",
      target: { clientSolveId: "aaaaaaaa" },
      penalty: "+2",
      opId: "edit",
      seq: 2,
      createdAt: 1,
    } as OutboxOp;
    const refused = { ...create, failed: { reason: "no", at: 1 } } as OutboxOp;
    expect(nextBatch([refused, edit], 10)).toEqual([]);
    expect(nextBatch([create, edit], 10)).toHaveLength(2);
  });
});

describe("several tabs", () => {
  it("uploads what another tab left behind when it had the lock", async () => {
    const server = solveServer();
    let otherTabUploading = true;
    const locks = localLocks();
    const { engine, storage, time } = makeEngine(async (ops) => server.apply(ops), {
      locks: {
        write: locks.write,
        drain: async (fn) => (otherTabUploading ? false : await locks.drain(fn)),
      },
    });
    await engine.reload();
    engine.setConnectivity(online);
    await engine.recordCreate(solve("aaaaaaaa"));
    await flush();
    expect(server.rows.size).toBe(0);
    expect(time.pending.map((t) => t.ms)).toEqual([LOCK_RECHECK_MS]);

    otherTabUploading = false;
    await time.fire();
    expect(server.rows.has("aaaaaaaa")).toBe(true);
    expect(storage.ops).toEqual([]);
  });
});

describe("storage failing during an upload", () => {
  it("retries instead of stopping for good", async () => {
    const server = solveServer();
    const storage = memoryStorage();
    const write = storage.writeOps;
    const { engine, time } = makeEngine(async (ops) => server.apply(ops), { storage });
    await engine.reload();
    await engine.recordCreate(solve("aaaaaaaa"));
    storage.writeOps = async () => {
      throw new Error("Storage closed");
    };
    engine.setConnectivity(online);
    await flush();
    expect(engine.getState().status).toBe("retrying");

    storage.writeOps = write;
    await time.fire();
    expect(server.rows.has("aaaaaaaa")).toBe(true);
    expect(engine.getState().status).toBe("synced");
  });
});

describe("accepted changes", () => {
  it("are announced once the server has them, and only those", async () => {
    const onAccepted = vi.fn();
    const { engine } = makeEngine(
      async (ops) =>
        ops.map((op, i) => ({
          opId: op.opId,
          status: (["applied", "recovered", "rejected"] as const)[i],
        })),
      { onAccepted },
    );
    await engine.reload();
    for (const id of ["aaaaaaaa", "bbbbbbbb", "cccccccc"]) await engine.recordCreate(solve(id));
    engine.setConnectivity(online);
    await flush();
    const accepted = onAccepted.mock.calls.flatMap(([ops]) => ops as OutboxOp[]);
    expect(accepted).toHaveLength(1);
    expect(accepted[0]).toMatchObject({ clientSolveId: "aaaaaaaa" });
  });
});

describe("classifyError", () => {
  it("knows an auth failure by its code when production hides the message", () => {
    const hidden = Object.assign(new Error("[Request ID: 1] Server Error"), {
      data: { code: SYNC_AUTH_ERROR },
    });
    expect(classifyError(hidden)).toBe("auth");
    expect(classifyError(new Error("[Request ID: 1] Server Error"))).toBe("transient");
  });
});

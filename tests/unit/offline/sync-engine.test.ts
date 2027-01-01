import { describe, expect, it, vi } from "vitest";
import type { CreateOp, OpResult, OutboxOp } from "@/lib/offline/outbox";
import {
  AUTH_RECHECK_MS,
  SyncEngine,
  type OutboxStorage,
  type SyncTransport,
  type WireOp,
} from "@/lib/offline/sync-engine";

function memoryStorage(initial: OutboxOp[] = []): OutboxStorage & { ops: OutboxOp[] } {
  const storage = {
    ops: initial,
    async readOps() {
      return storage.ops;
    },
    async writeOps(_previous: OutboxOp[], next: OutboxOp[]) {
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

/** A server that applies everything and remembers what it saw. */
function fakeServer() {
  const received: WireOp[][] = [];
  const transport = vi.fn<SyncTransport>(async (ops) => {
    received.push(ops);
    return ops.map((op): OpResult => ({ opId: op.opId, status: "applied" }));
  });
  return { transport, received };
}

/** Manual timers so backoff is deterministic. */
function timers() {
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
      const next = pending.shift();
      next?.fn();
      await flush();
    },
  };
}

async function flush() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function makeEngine(
  transport: SyncTransport,
  storage = memoryStorage(),
  clock = timers(),
) {
  const engine = new SyncEngine({
    storage,
    transport,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    random: () => 1,
  });
  return { engine, storage, clock };
}

describe("SyncEngine", () => {
  it("stores a solve locally while offline and uploads it on reconnect", async () => {
    const server = fakeServer();
    const { engine, storage } = makeEngine(server.transport);
    await engine.reload();
    engine.setConnectivity({ connected: false, authenticated: true });

    await engine.recordCreate(solve("aaaaaaaa"));
    expect(storage.ops).toHaveLength(1);
    expect(server.transport).not.toHaveBeenCalled();
    expect(engine.getState().status).toBe("offline");

    engine.setConnectivity({ connected: true, authenticated: true });
    await flush();
    expect(server.received).toHaveLength(1);
    expect(storage.ops).toEqual([]);
    expect(engine.getState().status).toBe("synced");
    expect(engine.getState().lastSyncedAt).not.toBeNull();
  });

  it("uploads in order, in batches of at most 100", async () => {
    const server = fakeServer();
    const { engine } = makeEngine(server.transport);
    await engine.reload();
    for (let i = 0; i < 150; i++) {
      await engine.recordCreate(solve(`solve-${String(i).padStart(4, "0")}`));
    }
    engine.setConnectivity({ connected: true, authenticated: true });
    await flush();

    expect(server.received.map((batch) => batch.length)).toEqual([100, 50]);
    const sent = server.received.flat() as Array<WireOp & { clientSolveId: string }>;
    expect(sent[0].clientSolveId).toBe("solve-0000");
    expect(sent[149].clientSolveId).toBe("solve-0149");
  });

  it("waits for sign-in before uploading", async () => {
    const server = fakeServer();
    const { engine } = makeEngine(server.transport);
    await engine.reload();
    engine.setConnectivity({ connected: true, authenticated: false });
    await engine.recordCreate(solve("aaaaaaaa"));
    await flush();
    expect(server.transport).not.toHaveBeenCalled();
    expect(engine.getState().status).toBe("needs-auth");

    engine.setConnectivity({ connected: true, authenticated: true });
    await flush();
    expect(server.transport).toHaveBeenCalledTimes(1);
  });

  it("keeps changes and retries with backoff when an upload fails", async () => {
    let fail = true;
    const transport = vi.fn<SyncTransport>(async (ops) => {
      if (fail) throw new Error("Connection lost");
      return ops.map((op) => ({ opId: op.opId, status: "applied" as const }));
    });
    const { engine, storage, clock } = makeEngine(transport);
    await engine.reload();
    engine.setConnectivity({ connected: true, authenticated: true });
    await engine.recordCreate(solve("aaaaaaaa"));
    await flush();

    expect(storage.ops).toHaveLength(1);
    expect(storage.ops[0].inflight).toBe(false);
    expect(engine.getState().status).toBe("retrying");
    expect(clock.pending[0].ms).toBe(1000);

    await clock.fire();
    expect(clock.pending[0].ms).toBe(2000);

    fail = false;
    await clock.fire();
    expect(storage.ops).toEqual([]);
    expect(engine.getState().status).toBe("synced");
  });

  it("pauses on auth errors instead of retrying in a loop", async () => {
    const transport = vi.fn<SyncTransport>(async () => {
      throw new Error("Not authenticated");
    });
    const { engine, storage, clock } = makeEngine(transport);
    await engine.reload();
    engine.setConnectivity({ connected: true, authenticated: true });
    await engine.recordCreate(solve("aaaaaaaa"));
    await flush();

    expect(transport).toHaveBeenCalledTimes(1);
    expect(storage.ops).toHaveLength(1);
    expect(engine.getState().status).toBe("needs-auth");
    expect(clock.pending.map((t) => t.ms)).toEqual([AUTH_RECHECK_MS]);
  });

  it("keeps refused changes as failed until the user retries or discards", async () => {
    let reject = true;
    const transport = vi.fn<SyncTransport>(async (ops) =>
      ops.map((op) => ({
        opId: op.opId,
        status: reject ? ("rejected" as const) : ("applied" as const),
        reason: reject ? "Invalid solve time" : undefined,
      })),
    );
    const { engine, storage } = makeEngine(transport);
    await engine.reload();
    engine.setConnectivity({ connected: true, authenticated: true });
    await engine.recordCreate(solve("aaaaaaaa"));
    await flush();

    expect(storage.ops[0].failed?.reason).toBe("Invalid solve time");
    expect(engine.getState().summary).toMatchObject({ pending: 0, failed: 1 });
    expect(engine.getState().status).toBe("synced");
    expect(transport).toHaveBeenCalledTimes(1);

    reject = false;
    await engine.retryFailed();
    await flush();
    expect(storage.ops).toEqual([]);
  });

  it("resends ops left in flight by a tab that closed", async () => {
    const server = fakeServer();
    const stranded: CreateOp = {
      ...solve("aaaaaaaa"),
      kind: "create",
      opId: "op-1",
      seq: 1,
      createdAt: 1,
      inflight: true,
    };
    const { engine, storage } = makeEngine(server.transport, memoryStorage([stranded]));
    engine.setConnectivity({ connected: true, authenticated: true });
    await engine.reload();
    await flush();

    expect(server.received.flat().map((op) => op.opId)).toEqual(["op-1"]);
    expect(storage.ops).toEqual([]);
  });

  it("accepts new solves while an upload is still waiting for the server", async () => {
    let answer: (results: OpResult[]) => void = () => {};
    const transport = vi.fn<SyncTransport>(
      () => new Promise<OpResult[]>((resolve) => (answer = resolve)),
    );
    const { engine, storage } = makeEngine(transport);
    await engine.reload();
    engine.setConnectivity({ connected: true, authenticated: true });
    await engine.recordCreate(solve("aaaaaaaa"));
    await flush();

    // The socket dropped mid-upload; the user keeps solving and edits the
    // solve that is in flight.
    await engine.recordCreate(solve("bbbbbbbb"));
    await engine.recordUpdate({ clientSolveId: "aaaaaaaa" }, { penalty: "+2" });
    expect(storage.ops.map((op) => op.kind)).toEqual(["create", "create", "update"]);

    const [first] = transport.mock.calls[0][0];
    answer([{ opId: first.opId, status: "applied" }]);
    await flush();
    expect(transport).toHaveBeenCalledTimes(2);
    expect(transport.mock.calls[1][0].map((op) => op.kind)).toEqual(["create", "update"]);
  });
});

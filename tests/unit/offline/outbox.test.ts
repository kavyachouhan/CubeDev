import { describe, expect, it } from "vitest";
import {
  BACKOFF_CAP_MS,
  addCreate,
  addDelete,
  addUpdate,
  applyResults,
  backoffDelay,
  classifyError,
  clientSolveKey,
  newClientId,
  nextBatch,
  pendingCreates,
  releaseInflight,
  summarize,
  targetFor,
  toWire,
  type CreateOp,
  type OutboxOp,
} from "@/lib/offline/outbox";
import { clampSolvedAt, isValidClientId, isValidSolveTime } from "@/lib/offline/sync-rules";

function create(clientSolveId: string) {
  return {
    clientSolveId,
    sessionId: "session-1",
    event: "333",
    scramble: "R U",
    time: 10_000,
    penalty: "none" as const,
    solvedAt: 1_000,
  };
}

function withCreates(...ids: string[]): OutboxOp[] {
  return ids.reduce<OutboxOp[]>((ops, id) => addCreate(ops, create(id), 1), []);
}

describe("client ids", () => {
  it("are accepted by the server's rules", () => {
    for (let i = 0; i < 50; i++) expect(isValidClientId(newClientId())).toBe(true);
  });

  it("target a pending solve by its client id, and a synced one by either", () => {
    expect(targetFor({ id: clientSolveKey("abc12345") })).toEqual({ clientSolveId: "abc12345" });
    expect(targetFor({ id: "server-id", clientSolveId: "abc12345" })).toEqual({
      clientSolveId: "abc12345",
    });
    expect(targetFor({ id: "server-id" })).toEqual({ solveId: "server-id" });
  });
});

describe("folding changes into the outbox", () => {
  it("queues creates in order", () => {
    const ops = withCreates("aaaaaaaa", "bbbbbbbb");
    expect(ops.map((op) => op.seq)).toEqual([1, 2]);
    expect(nextBatch(ops, 10).map((op) => (op as CreateOp).clientSolveId)).toEqual([
      "aaaaaaaa",
      "bbbbbbbb",
    ]);
  });

  it("folds a penalty into a solve that has not been sent", () => {
    const ops = addUpdate(withCreates("aaaaaaaa"), { clientSolveId: "aaaaaaaa" }, {
      penalty: "+2",
    });
    expect(ops).toHaveLength(1);
    expect((ops[0] as CreateOp).penalty).toBe("+2");
  });

  it("does not overwrite fields with undefined", () => {
    let ops = addUpdate(withCreates("aaaaaaaa"), { clientSolveId: "aaaaaaaa" }, {
      comment: "pop",
    });
    ops = addUpdate(ops, { clientSolveId: "aaaaaaaa" }, { penalty: "DNF", comment: undefined });
    expect((ops[0] as CreateOp).comment).toBe("pop");
    expect((ops[0] as CreateOp).penalty).toBe("DNF");
  });

  it("queues a separate edit once the create is in flight", () => {
    const ops = withCreates("aaaaaaaa").map((op) => ({ ...op, inflight: true }));
    const next = addUpdate(ops, { clientSolveId: "aaaaaaaa" }, { penalty: "+2" });
    expect(next).toHaveLength(2);
    expect((next[0] as CreateOp).penalty).toBe("none");
    expect(next[1]).toMatchObject({ kind: "update", penalty: "+2" });
  });

  it("merges repeated edits to a synced solve", () => {
    let ops = addUpdate([], { solveId: "s1" }, { penalty: "+2" });
    ops = addUpdate(ops, { solveId: "s1" }, { comment: "nice" });
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ kind: "update", penalty: "+2", comment: "nice" });
  });

  it("forgets a solve deleted before it was sent", () => {
    let ops = withCreates("aaaaaaaa", "bbbbbbbb");
    ops = addUpdate(ops, { clientSolveId: "aaaaaaaa" }, { penalty: "+2" });
    ops = addDelete(ops, { clientSolveId: "aaaaaaaa" });
    expect(ops.map((op) => (op as CreateOp).clientSolveId)).toEqual(["bbbbbbbb"]);
  });

  it("queues a delete after a create that is already on its way", () => {
    const ops = withCreates("aaaaaaaa").map((op) => ({ ...op, inflight: true }));
    const next = addDelete(ops, { clientSolveId: "aaaaaaaa" });
    expect(next.map((op) => op.kind)).toEqual(["create", "delete"]);
  });

  it("drops pending edits when a synced solve is deleted", () => {
    let ops = addUpdate([], { solveId: "s1" }, { penalty: "+2" });
    ops = addDelete(ops, { solveId: "s1" });
    expect(ops.map((op) => op.kind)).toEqual(["delete"]);
  });
});

describe("server answers", () => {
  it("removes answered ops and keeps rejected ones as failed", () => {
    const ops = withCreates("aaaaaaaa", "bbbbbbbb", "cccccccc");
    const [a, b] = ops;
    const next = applyResults(
      ops,
      [
        { opId: a.opId, status: "applied", solveId: "s-a" },
        { opId: b.opId, status: "rejected", reason: "Invalid solve time" },
      ],
      5,
    );
    expect(next).toHaveLength(2);
    expect(next[0].failed).toEqual({ reason: "Invalid solve time", at: 5 });
    expect(nextBatch(next, 10)).toHaveLength(1);
    expect(summarize(next)).toMatchObject({ pending: 1, failed: 1 });
    expect(pendingCreates(next).map((p) => p.state)).toEqual(["failed", "pending"]);
  });

  it("treats duplicate, recovered and gone as done", () => {
    const ops = withCreates("aaaaaaaa", "bbbbbbbb", "cccccccc");
    const next = applyResults(
      ops,
      ops.map((op, i) => ({
        opId: op.opId,
        status: (["duplicate", "recovered", "gone"] as const)[i],
      })),
    );
    expect(next).toEqual([]);
  });

  it("releases ops that were sent but never answered", () => {
    const ops = withCreates("aaaaaaaa").map((op) => ({ ...op, inflight: true }));
    expect(releaseInflight(ops)[0].inflight).toBe(false);
  });

  it("strips local bookkeeping before sending", () => {
    const [op] = withCreates("aaaaaaaa");
    const wire = toWire({ ...op, inflight: true });
    expect(wire).not.toHaveProperty("seq");
    expect(wire).not.toHaveProperty("inflight");
    expect(wire).toMatchObject({ kind: "create", clientSolveId: "aaaaaaaa" });
  });
});

describe("retry policy", () => {
  it("backs off exponentially with jitter up to a cap", () => {
    expect(backoffDelay(0, () => 1)).toBe(1000);
    expect(backoffDelay(3, () => 1)).toBe(8000);
    expect(backoffDelay(30, () => 1)).toBe(BACKOFF_CAP_MS);
    expect(backoffDelay(5, () => 0)).toBe(0);
  });

  it("waits for sign-in on auth errors and retries everything else", () => {
    expect(classifyError(new Error("[CONVEX M] Not authenticated"))).toBe("auth");
    expect(classifyError(new Error("Not authorized"))).toBe("auth");
    expect(classifyError(new Error("Connection lost"))).toBe("transient");
    expect(classifyError("weird")).toBe("transient");
  });
});

describe("shared validation", () => {
  const now = 10_000_000_000;
  it("keeps plausible solve dates and clamps the rest", () => {
    expect(clampSolvedAt(now - 1000, now)).toBe(now - 1000);
    expect(clampSolvedAt(now + 60_000, now)).toBe(now);
    expect(clampSolvedAt(now + 24 * 3600_000, now)).toBe(now);
    expect(clampSolvedAt(now - 40 * 24 * 3600_000, now)).toBe(now);
    expect(clampSolvedAt(Number.NaN, now)).toBe(now);
  });

  it("accepts real solve times only", () => {
    expect(isValidSolveTime(0)).toBe(true);
    expect(isValidSolveTime(8_123.4)).toBe(true);
    expect(isValidSolveTime(-1)).toBe(false);
    expect(isValidSolveTime(Infinity)).toBe(false);
  });
});

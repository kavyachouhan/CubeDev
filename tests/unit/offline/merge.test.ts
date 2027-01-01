import { describe, expect, it } from "vitest";
import type { TimerRecord } from "@/lib/stats-utils";
import { addCreate, addDelete, addUpdate, type OutboxOp } from "@/lib/offline/outbox";
import { findSolve, mergePending, recordIdFor } from "@/lib/offline/merge";

function serverSolve(id: string, extra: Partial<TimerRecord> = {}): TimerRecord {
  return {
    id,
    serverId: id,
    time: 10_000,
    timestamp: new Date(1_000),
    scramble: "R U",
    penalty: "none",
    finalTime: 10_000,
    event: "333",
    sessionId: "session-1",
    ...extra,
  };
}

function pending(clientSolveId: string, sessionId = "session-1") {
  return {
    clientSolveId,
    sessionId,
    event: "333",
    scramble: "F2",
    time: 9_000,
    penalty: "none" as const,
    solvedAt: 2_000,
  };
}

describe("mergePending", () => {
  it("returns the server's solves untouched when nothing is waiting", () => {
    const base = [serverSolve("s1")];
    expect(mergePending(base, [])).toBe(base);
  });

  it("adds solves that are waiting to sync, marked as pending", () => {
    const ops = addCreate([], pending("aaaaaaaa"));
    const [server, local] = mergePending([serverSolve("s1")], ops);
    expect(server.id).toBe("s1");
    expect(local).toMatchObject({
      id: "c:aaaaaaaa",
      clientSolveId: "aaaaaaaa",
      finalTime: 9_000,
      syncState: "pending",
    });
    expect(local.timestamp.getTime()).toBe(2_000);
  });

  it("shows a solve once when the server's copy arrives before the outbox clears", () => {
    const ops = addCreate([], pending("aaaaaaaa"));
    const synced = serverSolve("s9", { id: "c:aaaaaaaa", clientSolveId: "aaaaaaaa" });
    const merged = mergePending([synced], ops);
    expect(merged).toHaveLength(1);
    expect(merged[0].serverId).toBe("s9");
  });

  it("applies pending edits and recomputes the final time", () => {
    const ops = addUpdate([], { solveId: "s1" }, { penalty: "+2", comment: "pop" });
    const [solve] = mergePending([serverSolve("s1")], ops);
    expect(solve).toMatchObject({
      penalty: "+2",
      finalTime: 12_000,
      notes: "pop",
      syncState: "pending",
    });
  });

  it("hides solves with a pending delete", () => {
    const ops = addDelete([], { solveId: "s1" });
    expect(mergePending([serverSolve("s1"), serverSolve("s2")], ops).map((s) => s.id)).toEqual([
      "s2",
    ]);
  });

  it("keeps a failed solve visible and says so", () => {
    const ops: OutboxOp[] = addCreate([], pending("aaaaaaaa")).map((op) => ({
      ...op,
      failed: { reason: "Invalid solve time", at: 1 },
    }));
    expect(mergePending([], ops)[0].syncState).toBe("failed");
  });

  it("limits pending solves to one session when asked", () => {
    let ops = addCreate([], pending("aaaaaaaa", "session-1"));
    ops = addCreate(ops, pending("bbbbbbbb", "session-2"));
    expect(mergePending([], ops, { sessionId: "session-2" }).map((s) => s.clientSolveId)).toEqual([
      "bbbbbbbb",
    ]);
  });
});

describe("ids", () => {
  it("keeps a client key for solves recorded through the outbox", () => {
    expect(recordIdFor({ _id: "s1", clientSolveId: "aaaaaaaa" })).toBe("c:aaaaaaaa");
    expect(recordIdFor({ _id: "s1" })).toBe("s1");
  });

  it("finds a solve by its key or its database id", () => {
    const solves = [serverSolve("s9", { id: "c:aaaaaaaa", clientSolveId: "aaaaaaaa" })];
    expect(findSolve(solves, "c:aaaaaaaa")).toBe(solves[0]);
    expect(findSolve(solves, "s9")).toBe(solves[0]);
    expect(findSolve(solves, "nope")).toBeUndefined();
  });
});

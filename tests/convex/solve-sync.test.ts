import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { asUser, makeConvex, seedPair } from "../setup/convex";
import {
  MAX_SOLVE_AGE_MS,
  RECOVERED_SESSION_NAME,
  SYNC_AUTH_ERROR,
} from "../../lib/offline/sync-rules";
import { classifyError } from "../../lib/offline/outbox";

const DAY = 24 * 60 * 60 * 1000;

function createOp(
  sessionId: Id<"sessions">,
  clientSolveId: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    kind: "create" as const,
    opId: `op-${clientSolveId}`,
    clientSolveId,
    sessionId,
    event: "333",
    scramble: "R U R' U'",
    time: 12_345,
    penalty: "none" as const,
    solvedAt: Date.now() - 60_000,
    ...overrides,
  };
}

async function setup() {
  const t = makeConvex();
  const { userAId, userBId } = await seedPair(t);
  const asA = asUser(t, userAId);
  const asB = asUser(t, userBId);
  const sessionId = await asA.mutation(api.users.createSession, {
    userId: userAId,
    name: "Main",
    event: "333",
  });
  return { t, asA, asB, userAId, userBId, sessionId };
}

async function solvesOf(
  as: ReturnType<typeof asUser>,
  userId: Id<"users">,
) {
  return await as.query(api.users.getUserRecentSolves, { userId, limit: 100 });
}

describe("pushSolveOps", () => {
  it("requires a signed-in user", async () => {
    const { t, sessionId } = await setup();
    await expect(
      t.mutation(api.solveSync.pushSolveOps, {
        ops: [createOp(sessionId, "client-aaaa-0001")],
      }),
    ).rejects.toThrow(/Not authenticated/);
  });

  it("refuses another account's outbox, with a code the client can read", async () => {
    const { asA, userAId, userBId, sessionId } = await setup();
    const ops = [createOp(sessionId, "client-aaaa-0001")];
    const error = await asA
      .mutation(api.solveSync.pushSolveOps, { ops, owner: userBId })
      .then(() => null, (e: unknown) => e);
    expect(classifyError(error)).toBe("auth");
    expect(String((error as { data: { code: string } }).data.code ?? error)).toContain(
      SYNC_AUTH_ERROR,
    );
    expect(await solvesOf(asA, userAId)).toHaveLength(0);

    await asA.mutation(api.solveSync.pushSolveOps, { ops, owner: userAId });
    expect(await solvesOf(asA, userAId)).toHaveLength(1);
  });

  it("accepts an empty batch as a health check", async () => {
    const { asA, userAId } = await setup();
    expect(await asA.mutation(api.solveSync.pushSolveOps, { ops: [], owner: userAId })).toEqual([]);
  });

  it("stores a solve once even when the same batch is sent twice", async () => {
    const { asA, userAId, sessionId } = await setup();
    const ops = [
      createOp(sessionId, "client-aaaa-0001"),
      createOp(sessionId, "client-aaaa-0002", { penalty: "+2" }),
    ];

    const first = await asA.mutation(api.solveSync.pushSolveOps, { ops });
    const second = await asA.mutation(api.solveSync.pushSolveOps, { ops });

    expect(first.map((r) => r.status)).toEqual(["applied", "applied"]);
    expect(second.map((r) => r.status)).toEqual(["duplicate", "duplicate"]);
    expect(second[0].solveId).toBe(first[0].solveId);

    const solves = await solvesOf(asA, userAId);
    expect(solves).toHaveLength(2);
    const plusTwo = solves.find((s) => s.clientSolveId === "client-aaaa-0002");
    expect(plusTwo?.finalTime).toBe(14_345);

    const session = await asA.query(api.users.getUserSessions, { userId: userAId });
    expect(session.find((s) => s._id === sessionId)?.solveCount).toBe(2);
  });

  it("keeps the time a solve was recorded, within limits", async () => {
    const { asA, userAId, sessionId } = await setup();
    const twoDaysAgo = Date.now() - 2 * DAY;
    const before = Date.now();
    await asA.mutation(api.solveSync.pushSolveOps, {
      ops: [
        createOp(sessionId, "client-past-0001", { solvedAt: twoDaysAgo }),
        createOp(sessionId, "client-future-01", { solvedAt: Date.now() + DAY }),
        createOp(sessionId, "client-ancient-1", {
          solvedAt: Date.now() - MAX_SOLVE_AGE_MS - DAY,
        }),
      ],
    });

    const solves = await solvesOf(asA, userAId);
    const byId = new Map(solves.map((s) => [s.clientSolveId, s.solveDate]));
    expect(byId.get("client-past-0001")).toBe(twoDaysAgo);
    expect(byId.get("client-future-01")).toBeGreaterThanOrEqual(before);
    expect(byId.get("client-future-01")).toBeLessThanOrEqual(Date.now());
    expect(byId.get("client-ancient-1")).toBeGreaterThanOrEqual(before);
  });

  it("recomputes the final time on the server", async () => {
    const { asA, userAId, sessionId } = await setup();
    // The op has no finalTime field at all: the server derives it.
    await asA.mutation(api.solveSync.pushSolveOps, {
      ops: [createOp(sessionId, "client-dnf-00001", { penalty: "DNF" })],
    });
    const [solve] = await solvesOf(asA, userAId);
    expect(solve.penalty).toBe("DNF");
    expect(solve.finalTime).toBe(Infinity);
  });

  it("applies edits and deletes addressed by client id, in order", async () => {
    const { asA, userAId, sessionId } = await setup();
    const results = await asA.mutation(api.solveSync.pushSolveOps, {
      ops: [
        createOp(sessionId, "client-edit-0001"),
        createOp(sessionId, "client-gone-0001"),
        {
          kind: "update",
          opId: "op-edit",
          target: { clientSolveId: "client-edit-0001" },
          penalty: "+2",
          comment: "lockup",
        },
        { kind: "delete", opId: "op-del", target: { clientSolveId: "client-gone-0001" } },
      ],
    });
    expect(results.map((r) => r.status)).toEqual([
      "applied",
      "applied",
      "applied",
      "applied",
    ]);

    const solves = await solvesOf(asA, userAId);
    expect(solves).toHaveLength(1);
    expect(solves[0].penalty).toBe("+2");
    expect(solves[0].finalTime).toBe(14_345);
    expect(solves[0].comment).toBe("lockup");

    const sessions = await asA.query(api.users.getUserSessions, { userId: userAId });
    expect(sessions.find((s) => s._id === sessionId)?.solveCount).toBe(1);
  });

  it("reports a solve deleted elsewhere as gone instead of failing", async () => {
    const { asA, sessionId } = await setup();
    const [created] = await asA.mutation(api.solveSync.pushSolveOps, {
      ops: [createOp(sessionId, "client-race-0001")],
    });
    await asA.mutation(api.users.deleteSolve, { solveId: created.solveId! });

    const results = await asA.mutation(api.solveSync.pushSolveOps, {
      ops: [
        { kind: "update", opId: "u", target: { solveId: created.solveId }, penalty: "DNF" },
        { kind: "delete", opId: "d", target: { clientSolveId: "client-race-0001" } },
      ],
    });
    expect(results.map((r) => r.status)).toEqual(["gone", "gone"]);
  });

  it("recovers solves whose session was deleted on another device", async () => {
    const { asA, userAId, sessionId } = await setup();
    await asA.mutation(api.users.deleteSession, { sessionId });

    const [result] = await asA.mutation(api.solveSync.pushSolveOps, {
      ops: [createOp(sessionId, "client-orphan-01")],
    });
    expect(result.status).toBe("recovered");

    const sessions = await asA.query(api.users.getUserSessions, { userId: userAId });
    const recovered = sessions.find((s) => s.name === RECOVERED_SESSION_NAME);
    expect(recovered?.solveCount).toBe(1);

    // A second orphan reuses the same recovery session
    await asA.mutation(api.solveSync.pushSolveOps, {
      ops: [createOp(sessionId, "client-orphan-02")],
    });
    const after = await asA.query(api.users.getUserSessions, { userId: userAId });
    expect(after.filter((s) => s.name === RECOVERED_SESSION_NAME)).toHaveLength(1);
  });

  it("rejects bad operations without blocking the rest of the batch", async () => {
    const { asA, userAId, sessionId } = await setup();
    const results = await asA.mutation(api.solveSync.pushSolveOps, {
      ops: [
        createOp(sessionId, "bad id!"),
        createOp(sessionId, "client-negative", { time: -5 }),
        createOp(sessionId, "client-good-0001"),
      ],
    });
    expect(results.map((r) => r.status)).toEqual(["rejected", "rejected", "applied"]);
    expect(results[0].reason).toBeTruthy();
    expect(await solvesOf(asA, userAId)).toHaveLength(1);
  });

  it("never touches another user's solves or sessions", async () => {
    const { asA, asB, userAId, userBId, sessionId } = await setup();
    const [created] = await asA.mutation(api.solveSync.pushSolveOps, {
      ops: [createOp(sessionId, "client-owner-001")],
    });

    // B cannot edit or delete A's solve, by server id or by client id
    const results = await asB.mutation(api.solveSync.pushSolveOps, {
      ops: [
        { kind: "update", opId: "u", target: { solveId: created.solveId }, penalty: "DNF" },
        { kind: "delete", opId: "d", target: { clientSolveId: "client-owner-001" } },
      ],
    });
    expect(results.map((r) => r.status)).toEqual(["gone", "gone"]);
    const [aSolve] = await solvesOf(asA, userAId);
    expect(aSolve.penalty).toBe("none");

    // B reusing A's client id makes B's own solve, not a "duplicate" of A's
    const [bResult] = await asB.mutation(api.solveSync.pushSolveOps, {
      ops: [createOp(sessionId, "client-owner-001")],
    });
    expect(bResult.status).toBe("recovered");
    expect(bResult.solveId).not.toBe(created.solveId);
    expect(await solvesOf(asB, userBId)).toHaveLength(1);
    expect(await solvesOf(asA, userAId)).toHaveLength(1);
  });

  it("refuses oversized batches", async () => {
    const { asA, sessionId } = await setup();
    const ops = Array.from({ length: 101 }, (_, i) =>
      createOp(sessionId, `client-bulk-${String(i).padStart(4, "0")}`),
    );
    await expect(
      asA.mutation(api.solveSync.pushSolveOps, { ops }),
    ).rejects.toThrow(/at most 100/);
  });
});

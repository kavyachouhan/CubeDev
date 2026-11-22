import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { asUser, makeConvex, scrambleSet, seedPair, type TestConvex } from "../setup/convex";

afterEach(() => {
  vi.useRealTimers();
});

async function newSession(t: TestConvex, userId: Id<"users">, event = "333") {
  return await asUser(t, userId).mutation(api.users.createSession, {
    userId,
    name: "Session",
    event,
  });
}

async function save(
  t: TestConvex,
  userId: Id<"users">,
  sessionId: Id<"sessions">,
  extra: Record<string, unknown>,
) {
  const solveId = await asUser(t, userId).mutation(api.users.saveSolve, {
    userId,
    sessionId,
    event: "333",
    scramble: "R U",
    time: 10_000,
    penalty: "none",
    finalTime: 0,
    ...extra,
  } as never);
  return (await t.run(async (ctx) => ctx.db.get(solveId)))!;
}

describe("solves: inspection penalties and final time", () => {
  it("adds an inspection +2", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    const sessionId = await newSession(t, userAId);
    const solve = await save(t, userAId, sessionId, { inspectionPenalty: "+2" });
    expect(solve.inspectionPenalty).toBe("+2");
    expect(solve.finalTime).toBe(12_000);
  });

  it("sums inspection +2 and manual +2 into +4", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    const sessionId = await newSession(t, userAId);
    const solve = await save(t, userAId, sessionId, {
      penalty: "+2",
      inspectionPenalty: "+2",
    });
    expect(solve.finalTime).toBe(14_000);
  });

  it("makes an inspection DNF a DNF", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    const sessionId = await newSession(t, userAId);
    const solve = await save(t, userAId, sessionId, {
      time: 0,
      inspectionPenalty: "DNF",
    });
    expect(solve.finalTime).toBe(Infinity);
  });

  it("keeps the stored inspection penalty when only the manual penalty is edited", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    const sessionId = await newSession(t, userAId);
    const solve = await save(t, userAId, sessionId, { inspectionPenalty: "+2" });
    await asUser(t, userAId).mutation(api.users.updateSolve, {
      solveId: solve._id,
      penalty: "+2",
    });
    const updated = await t.run(async (ctx) => ctx.db.get(solve._id));
    expect(updated?.inspectionPenalty).toBe("+2");
    expect(updated?.finalTime).toBe(14_000);
  });

  it("scores a Multi-Blind attempt and DNFs a losing score", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    const sessionId = await newSession(t, userAId, "333mbf");
    const good = await save(t, userAId, sessionId, {
      event: "333mbf",
      scramble: "R U\nF D",
      time: 900_000,
      mbld: { solved: 2, attempted: 2 },
    });
    expect(good.mbld).toEqual({ solved: 2, attempted: 2 });
    expect(good.finalTime).toBe(900_000);
    const bad = await save(t, userAId, sessionId, {
      event: "333mbf",
      time: 900_000,
      mbld: { solved: 1, attempted: 2 },
    });
    expect(bad.finalTime).toBe(Infinity);
  });

  it("normalizes legacy event ids on write", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    const sessionId = await newSession(t, userAId, "444bld");
    const session = await t.run(async (ctx) => ctx.db.get(sessionId));
    expect(session?.event).toBe("444bf");
    const solve = await save(t, userAId, sessionId, { event: "444bld" });
    expect(solve.event).toBe("444bf");
  });
});

describe("pre-computed event stats", () => {
  it("counts an inspection DNF as DNF and ranks Multi-Blind by score", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    const sessionId = await newSession(t, userAId);
    await save(t, userAId, sessionId, { time: 9_000 });
    await save(t, userAId, sessionId, { time: 0, inspectionPenalty: "DNF" });
    const stats = await t.mutation(internal.users.recalculateUserEventStats, {
      userId: userAId,
      event: "333",
    });
    expect(stats).toMatchObject({ totalSolves: 2, totalNonDnfSolves: 1, bestSingle: 9_000 });

    const mbldSession = await newSession(t, userAId, "333mbf");
    await save(t, userAId, mbldSession, { event: "333mbf", time: 1_500_000, mbld: { solved: 3, attempted: 4 } });
    await save(t, userAId, mbldSession, { event: "333mbf", time: 1_000_000, mbld: { solved: 2, attempted: 2 } });
    const mbld = await t.mutation(internal.users.recalculateUserEventStats, {
      userId: userAId,
      event: "333mbf",
    });
    // 3/4 (2 points) loses to 2/2 (2 points) on time
    expect(mbld?.bestMbld).toEqual({ solved: 2, attempted: 2, timeMs: 1_000_000 });
    expect(mbld?.bestAo5).toBeUndefined();
  });
});

describe("migrateLegacyEventIds", () => {
  it("rewrites legacy ids and merges legacy stats rows, idempotently", async () => {
    vi.useFakeTimers();
    const t = makeConvex();
    const { userAId } = await seedPair(t);

    // Seed data as the old Timer and the csTimer import used to write it
    const { legacySession, importSession } = await t.run(async (ctx) => {
      const now = Date.now();
      const base = { userId: userAId, createdAt: now, updatedAt: now, isActive: true, solveCount: 1 };
      const legacySession = await ctx.db.insert("sessions", { ...base, name: "Old", event: "333bld" });
      const importSession = await ctx.db.insert("sessions", { ...base, name: "Import", event: "333bf" });
      const solve = { userId: userAId, scramble: "R", penalty: "none" as const, createdAt: now };
      await ctx.db.insert("solves", { ...solve, sessionId: legacySession, event: "333bld", time: 30_000, finalTime: 30_000, solveDate: now });
      await ctx.db.insert("solves", { ...solve, sessionId: importSession, event: "333bf", time: 40_000, finalTime: 40_000, solveDate: now + 1 });
      const stats = { userId: userAId, totalSolves: 1, totalNonDnfSolves: 1, activeDays: 1, updatedAt: now };
      await ctx.db.insert("userEventStats", { ...stats, event: "333bld", bestSingle: 30_000 });
      await ctx.db.insert("userEventStats", { ...stats, event: "333bf", bestSingle: 40_000 });
      return { legacySession, importSession };
    });

    const run = async () => {
      await t.mutation(internal.users.migrateLegacyEventIds, {});
      await t.finishAllScheduledFunctions(vi.runAllTimers);
    };
    await run();

    const after = await t.run(async (ctx) => ({
      sessions: [await ctx.db.get(legacySession), await ctx.db.get(importSession)].map((s) => s?.event),
      solves: (await ctx.db.query("solves").collect()).map((s) => s.event),
      stats: (await ctx.db.query("userEventStats").collect()).map((s) => [s.event, s.totalSolves, s.bestSingle]),
    }));
    expect(after.sessions).toEqual(["333bf", "333bf"]);
    expect(after.solves).toEqual(["333bf", "333bf"]);
    // One merged row covering both solves
    expect(after.stats).toEqual([["333bf", 2, 30_000]]);

    // Running again changes nothing
    await run();
    const again = await t.run(async (ctx) => (await ctx.db.query("userEventStats").collect()).length);
    expect(again).toBe(1);
  });
});

describe("challenge room solves", () => {
  async function joinedRoom(t: TestConvex, userId: Id<"users">, event = "333") {
    const room = await asUser(t, userId).mutation(api.challengeRooms.createRoom, {
      userId,
      name: "Room",
      event,
      format: "ao5",
      scrambles: scrambleSet,
    });
    await asUser(t, userId).mutation(api.challengeRooms.joinRoom, { userId, roomId: room.roomId });
    return room.roomId;
  }

  it("adds inspection +2 to a manual +2 (+4)", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    const roomId = await joinedRoom(t, userAId);
    const solveId = await asUser(t, userAId).mutation(api.challengeRooms.submitSolve, {
      userId: userAId,
      roomId,
      solveNumber: 1,
      time: 10_000,
      penalty: "+2",
      inspectionPenalty: "+2",
    });
    const solve = await t.run(async (ctx) => ctx.db.get(solveId));
    expect(solve?.finalTime).toBe(14_000);
  });

  it("stores an inspection DNF with the room DNF sentinel and counts it", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    const roomId = await joinedRoom(t, userAId);
    for (let i = 1; i <= 5; i++) {
      await asUser(t, userAId).mutation(api.challengeRooms.submitSolve, {
        userId: userAId,
        roomId,
        solveNumber: i,
        time: i === 1 ? 0 : 10_000 + i * 1_000,
        penalty: "none",
        inspectionPenalty: i === 1 ? "DNF" : "none",
      });
    }
    const participant = await t.run(async (ctx) =>
      (await ctx.db.query("roomParticipants").collect())[0],
    );
    expect(participant.dnfCount).toBe(1);
    // Times DNF, 12, 13, 14, 15: drop the DNF (worst) and 12 (best) → mean of 13, 14, 15
    expect(participant.average).toBe(14_000);
    const dnf = await t.run(async (ctx) =>
      (await ctx.db.query("roomSolves").collect()).find((s) => s.solveNumber === 1),
    );
    expect(dnf?.finalTime).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("normalizes a legacy room event id", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    const roomId = await joinedRoom(t, userAId, "333bld");
    const room = await t.query(api.challengeRooms.getRoomDetails, { roomId });
    expect(room?.room.event).toBe("333bf");
  });
});

describe("deleteSession", () => {
  it("recalculates stats for the events it removed", async () => {
    vi.useFakeTimers();
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    const sessionId = await newSession(t, userAId);
    await save(t, userAId, sessionId, { time: 9_000 });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const before = await t.run(async (ctx) => (await ctx.db.query("userEventStats").collect()).length);
    expect(before).toBe(1);

    await asUser(t, userAId).mutation(api.users.deleteSession, { sessionId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const after = await t.run(async (ctx) => (await ctx.db.query("userEventStats").collect()).length);
    expect(after).toBe(0);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { DAY_MS, localDay } from "../../lib/algorithms/day";
import type { Rating } from "../../lib/algorithms/srs";
import { asUser, makeConvex, seedPair, type TestConvex } from "../setup/convex";

const T0 = new Date(2026, 5, 10, 12).getTime();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
});
afterEach(() => vi.useRealTimers());

async function seedCases(t: TestConvex, names = ["T Perm", "Y Perm", "Na Perm"]) {
  return await t.run(async (ctx) => {
    const setId = await ctx.db.insert("algorithmSets", {
      name: "PLL",
      slug: "pll",
      category: "CFOP",
      description: "pll",
      caseCount: names.length,
      difficulty: "intermediate",
      order: 1,
      isPublished: true,
      createdAt: T0,
    });
    const caseIds: Id<"algorithmCases">[] = [];
    for (const [i, caseName] of names.entries()) {
      const caseId = await ctx.db.insert("algorithmCases", {
        setId,
        caseName,
        slug: caseName.toLowerCase().replace(/\s+/g, "-"),
        setupMoves: "R U R' U'",
        recognition: ["headlights"],
        difficulty: 5,
        frequency: 3,
        order: i + 1,
        createdAt: T0,
      });
      await ctx.db.insert("algorithms", {
        caseId,
        notation: "R U R' U'",
        moveCount: 4,
        popularity: 90,
        isDefault: true,
        createdAt: T0,
      });
      caseIds.push(caseId);
    }
    return caseIds;
  });
}

const caseRef = (caseId: Id<"algorithmCases">) => ({ kind: "case" as const, caseId });

async function setup() {
  const t = makeConvex();
  const { userAId, userBId } = await seedPair(t);
  const caseIds = await seedCases(t);
  const a = asUser(t, userAId);
  const progress = (caseId: Id<"algorithmCases">) =>
    t.run((ctx) =>
      ctx.db
        .query("userAlgorithmProgress")
        .withIndex("by_user_case", (q) => q.eq("userId", userAId).eq("caseId", caseId))
        .first(),
    );
  return { t, a, b: asUser(t, userBId), caseIds, progress };
}

let n = 0;
function start(caseId: Id<"algorithmCases">, at: number) {
  return {
    kind: "trainer.start" as const,
    opId: `op-${n++}`,
    ref: caseRef(caseId),
    day: localDay(new Date(at)),
    at,
  };
}
function review(
  caseId: Id<"algorithmCases">,
  at: number,
  expectedReviewCount: number,
  rating: Rating = "good",
  clientReviewId = `review-${n++}-padding`,
) {
  return {
    kind: "trainer.review" as const,
    opId: `op-${n++}`,
    ref: caseRef(caseId),
    rating,
    mode: "learn" as const,
    clientReviewId,
    expectedReviewCount,
    day: localDay(new Date(at)),
    at,
  };
}

describe("pushTrainerOps", () => {
  it("applies practice from an earlier day on that day", async () => {
    const { a, caseIds, progress } = await setup();
    const [caseId] = caseIds;
    const yesterday = T0 - DAY_MS;

    // Practised offline yesterday, synced today.
    const results = await a.mutation(api.trainer.pushTrainerOps, {
      ops: [
        start(caseId, yesterday),
        review(caseId, yesterday + 60_000, 0),
        review(caseId, yesterday + 120_000, 1),
      ],
    });
    expect(results.map((r) => r.status)).toEqual(["applied", "applied", "applied"]);

    const row = await progress(caseId);
    expect(row).toMatchObject({ learningStage: "learning", reviewCount: 2 });
    expect(row?.firstLearnedAt).toBe(yesterday);

    // Counted on yesterday's calendar day, not today's.
    const today = await a.query(api.trainerViews.getToday, { day: localDay(new Date(T0)) });
    expect(today?.done).toEqual({ reviews: 0, newLearned: 0 });
  });

  it("schedules from when the answer was given, exactly as online", async () => {
    const online = await setup();
    const offline = await setup();
    const [onlineCase] = online.caseIds;
    const [offlineCase] = offline.caseIds;
    const day = localDay(new Date(T0));

    await online.a.mutation(api.trainer.startLearning, { ref: caseRef(onlineCase), day });
    await online.a.mutation(api.trainer.recordReview, {
      ref: caseRef(onlineCase),
      rating: "good",
      mode: "learn",
      clientReviewId: "online-review-1",
      expectedReviewCount: 0,
      day,
    });

    const at = T0;
    vi.setSystemTime(T0 + 3 * DAY_MS); // synced three days later
    await offline.a.mutation(api.trainer.pushTrainerOps, {
      ops: [start(offlineCase, at), review(offlineCase, at, 0)],
    });

    const a = await online.progress(onlineCase);
    const b = await offline.progress(offlineCase);
    expect(b?.nextReviewDate).toBe(a?.nextReviewDate);
    expect(b?.stability).toBe(a?.stability);
    expect(b?.learningStage).toBe(a?.learningStage);
  });

  it("counts a retried batch once", async () => {
    const { a, caseIds, progress } = await setup();
    const [caseId] = caseIds;
    const ops = [start(caseId, T0), review(caseId, T0, 0)];
    await a.mutation(api.trainer.pushTrainerOps, { ops });
    const again = await a.mutation(api.trainer.pushTrainerOps, { ops });
    expect(again.map((r) => r.status)).toEqual(["applied", "duplicate"]);
    expect((await progress(caseId))?.reviewCount).toBe(1);
  });

  it("reports practice overtaken by another device as stale", async () => {
    const { a, caseIds } = await setup();
    const [caseId] = caseIds;
    await a.mutation(api.trainer.pushTrainerOps, {
      ops: [start(caseId, T0), review(caseId, T0, 0)],
    });
    // This device thought the algorithm had no reviews yet.
    const [late] = await a.mutation(api.trainer.pushTrainerOps, {
      ops: [review(caseId, T0 + 1000, 0)],
    });
    expect(late.status).toBe("stale");
  });

  it("refuses practice that is too old, from the future, or on the wrong day", async () => {
    const { a, caseIds, progress } = await setup();
    const [caseId] = caseIds;
    const results = await a.mutation(api.trainer.pushTrainerOps, {
      ops: [
        start(caseId, T0 - 8 * DAY_MS),
        start(caseId, T0 + DAY_MS),
        { ...start(caseId, T0), day: localDay(new Date(T0 - 3 * DAY_MS)) },
      ],
    });
    expect(results.map((r) => r.status)).toEqual(["rejected", "rejected", "rejected"]);
    expect(results.every((r) => r.reason)).toBe(true);
    expect(await progress(caseId)).toBeNull();
  });

  it("undoes an answer, and reports one that can't be undone as gone", async () => {
    const { a, caseIds, progress } = await setup();
    const [caseId] = caseIds;
    const answer = review(caseId, T0, 0, "good", "undo-me-review");
    await a.mutation(api.trainer.pushTrainerOps, { ops: [start(caseId, T0), answer] });
    const results = await a.mutation(api.trainer.pushTrainerOps, {
      ops: [
        { kind: "trainer.undo", opId: "u1", clientReviewId: "undo-me-review" },
        { kind: "trainer.undo", opId: "u2", clientReviewId: "undo-me-review" },
      ],
    });
    expect(results.map((r) => r.status)).toEqual(["applied", "gone"]);
    expect((await progress(caseId))?.reviewCount).toBe(0);
  });

  it("records session summaries and rejects bad ones without blocking the batch", async () => {
    const { a, caseIds, progress } = await setup();
    const [caseId] = caseIds;
    const session = {
      kind: "trainer.session" as const,
      mode: "learn" as const,
      casesReviewed: 1,
      accuracyRate: 100,
      durationMs: 30_000,
      at: T0,
    };
    const results = await a.mutation(api.trainer.pushTrainerOps, {
      ops: [
        { ...session, opId: "bad", casesReviewed: 0 },
        start(caseId, T0),
        { ...session, opId: "good" },
      ],
    });
    expect(results.map((r) => r.status)).toEqual(["rejected", "applied", "applied"]);
    expect(await progress(caseId)).not.toBeNull();
  });

  it("records a session summary once when it is sent again", async () => {
    const { t, a } = await setup();
    const session = (opId: string) => ({
      kind: "trainer.session" as const,
      mode: "learn" as const,
      casesReviewed: 1,
      accuracyRate: 100,
      durationMs: 30_000,
      at: T0,
      opId,
    });
    await a.mutation(api.trainer.pushTrainerOps, { ops: [session("one"), session("two")] });
    vi.setSystemTime(T0 + 60_000);
    const [again] = await a.mutation(api.trainer.pushTrainerOps, { ops: [session("one")] });
    expect(again.status).toBe("duplicate");
    const rows = await t.run((ctx) => ctx.db.query("algorithmPracticeSessions").collect());
    expect(rows).toHaveLength(2);
  });

  it("never touches another user's progress", async () => {
    const { a, b, caseIds } = await setup();
    const [caseId] = caseIds;
    await a.mutation(api.trainer.pushTrainerOps, {
      ops: [start(caseId, T0), review(caseId, T0, 0, "good", "a-owned-review")],
    });
    const [undo] = await b.mutation(api.trainer.pushTrainerOps, {
      ops: [{ kind: "trainer.undo", opId: "x", clientReviewId: "a-owned-review" }],
    });
    expect(undo.status).toBe("gone");
  });
});

describe("getOfflinePack", () => {
  it("carries what offline practice needs", async () => {
    const { a, caseIds } = await setup();
    const day = localDay(new Date(T0));
    await a.mutation(api.trainer.startLearning, { ref: caseRef(caseIds[0]), day });

    const pack = await a.query(api.trainerViews.getOfflinePack, { day });
    expect(pack?.builtFor).toEqual(day);
    expect(pack?.limits).toEqual({ newPerDay: 3, reviewsPerDay: 30 });
    expect(pack?.today.newLearned).toBe(1);
    expect(pack?.tracked).toHaveLength(1);
    expect(pack?.tracked[0]).toMatchObject({
      key: `case:${caseIds[0]}`,
      name: "T Perm",
      notation: "R U R' U'",
      setSlug: "pll",
    });
    expect(pack?.tracked[0].state.stage).toBe("learning");
    // The next ones to learn come with their details too.
    expect(pack?.focus?.upcoming.map((u) => u.name)).toEqual(["Y Perm", "Na Perm"]);
  });

  it("is empty without a session", async () => {
    const { t } = await setup();
    expect(
      await t.query(api.trainerViews.getOfflinePack, { day: localDay(new Date(T0)) }),
    ).toBeNull();
  });
});

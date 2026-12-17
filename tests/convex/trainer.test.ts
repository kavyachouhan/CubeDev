import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { DAY_MS, localDay } from "../../lib/algorithms/day";
import type { Rating } from "../../lib/algorithms/srs";
import { asUser, makeConvex, seedPair, type TestConvex } from "../setup/convex";

const T0 = new Date(2026, 5, 10, 12).getTime();
const today = () => localDay(new Date());
const goToDay = (n: number) => vi.setSystemTime(T0 + n * DAY_MS);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
});
afterEach(() => vi.useRealTimers());

async function seedSet(
  t: TestConvex,
  {
    slug = "pll",
    names = ["T Perm", "Y Perm", "Na Perm", "E Perm", "F Perm"],
  }: { slug?: string; names?: string[] } = {},
) {
  return await t.run(async (ctx) => {
    const setId = await ctx.db.insert("algorithmSets", {
      name: slug.toUpperCase(),
      slug,
      category: "CFOP",
      description: slug,
      caseCount: names.length,
      difficulty: "intermediate",
      order: 1,
      isPublished: true,
      createdAt: T0,
    });
    const caseIds: Id<"algorithmCases">[] = [];
    const algIds: Id<"algorithms">[] = [];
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
      caseIds.push(caseId);
      for (const isDefault of [true, false]) {
        algIds.push(
          await ctx.db.insert("algorithms", {
            caseId,
            notation: isDefault ? "R U R' U'" : "L' U' L U",
            moveCount: 4,
            popularity: 90,
            isDefault,
            createdAt: T0,
          }),
        );
      }
    }
    return { setId, caseIds, algIds };
  });
}

const caseRef = (caseId: Id<"algorithmCases">) => ({ kind: "case" as const, caseId });

async function setup() {
  const t = makeConvex();
  const { userAId, userBId } = await seedPair(t);
  const set = await seedSet(t);
  const a = asUser(t, userAId);
  let nextId = 0;

  const progress = (caseId: Id<"algorithmCases">) =>
    t.run((ctx) =>
      ctx.db
        .query("userAlgorithmProgress")
        .withIndex("by_user_case", (q) => q.eq("userId", userAId).eq("caseId", caseId))
        .first(),
    );
  const requireProgress = async (caseId: Id<"algorithmCases">) => {
    const row = await progress(caseId);
    if (!row) throw new Error("expected progress");
    return row;
  };
  const review = async (caseId: Id<"algorithmCases">, rating: Rating) =>
    a.mutation(api.trainer.recordReview, {
      ref: caseRef(caseId),
      rating,
      mode: "due",
      clientReviewId: `review-${nextId++}-padding`,
      expectedReviewCount: (await requireProgress(caseId)).reviewCount,
      day: today(),
    });
  const patch = async (caseId: Id<"algorithmCases">, fields: Partial<Doc<"userAlgorithmProgress">>) => {
    const row = await requireProgress(caseId);
    await t.run((ctx) => ctx.db.patch(row._id, fields));
  };
  return { t, userAId, userBId, ...set, a, b: asUser(t, userBId), progress, requireProgress, review, patch };
}

describe("learning and review", () => {
  it("walks a case from new to reviewing across two days", async () => {
    const { a, caseIds, review, requireProgress } = await setup();
    const [caseId] = caseIds;
    const start = { ref: caseRef(caseId), day: today() };
    await a.mutation(api.trainer.startLearning, start);
    await a.mutation(api.trainer.startLearning, start);

    await review(caseId, "good");
    await review(caseId, "good");
    expect((await a.query(api.trainerViews.getToday, { day: today() }))?.due.total).toBe(0);
    expect((await a.query(api.trainerViews.getToday, { day: today() }))?.done).toEqual({
      reviews: 2,
      newLearned: 1,
    });

    goToDay(1);
    expect((await a.query(api.trainerViews.getToday, { day: today() }))?.due.now).toBe(1);
    await review(caseId, "good");
    const row = await requireProgress(caseId);
    expect(row).toMatchObject({ learningStage: "reviewing", reviewCount: 3, accuracyRate: 100 });
    expect(row.nextReviewDate).toBeGreaterThan(Date.now());
  });

  it("brings mastered cases back when they're due", async () => {
    const { a, caseIds, patch, review, requireProgress } = await setup();
    await a.mutation(api.trainer.markKnown, { refs: [caseRef(caseIds[0])], day: today() });
    await patch(caseIds[0], { learningStage: "mastered", masteredAt: T0, nextReviewDate: T0 });

    const queue = await a.query(api.trainerViews.getPracticeQueue, { mode: "due", day: today() });
    expect(queue?.items.map((i) => i.name)).toEqual(["T Perm"]);
    expect(await a.query(api.trainerViews.getDueCount, {})).toBe(1);

    await review(caseIds[0], "again");
    const row = await requireProgress(caseIds[0]);
    expect(row).toMatchObject({ learningStage: "learning", lapseCount: 1 });
    expect(row.masteredAt).toBeUndefined();
  });

  it("ignores duplicate and stale answers", async () => {
    const { a, t, caseIds, requireProgress } = await setup();
    const ref = caseRef(caseIds[0]);
    await a.mutation(api.trainer.startLearning, { ref, day: today() });
    const answer = {
      ref,
      rating: "good" as const,
      mode: "due" as const,
      clientReviewId: "same-answer-id",
      expectedReviewCount: 0,
      day: today(),
    };
    expect(await a.mutation(api.trainer.recordReview, answer)).toEqual({ status: "recorded" });
    expect(await a.mutation(api.trainer.recordReview, answer)).toEqual({ status: "duplicate" });
    expect(
      await a.mutation(api.trainer.recordReview, { ...answer, clientReviewId: "another-tab-id" }),
    ).toEqual({ status: "stale" });
    expect((await requireProgress(caseIds[0])).reviewCount).toBe(1);
    expect(await t.run((ctx) => ctx.db.query("algorithmReviews").collect())).toHaveLength(1);
  });

  it("undoes the latest answer exactly, and only the latest", async () => {
    const { a, t, caseIds, requireProgress } = await setup();
    const ref = caseRef(caseIds[0]);
    await a.mutation(api.trainer.markKnown, { refs: [ref], day: today() });
    goToDay(7);
    const before = await requireProgress(caseIds[0]);
    const answer = (clientReviewId: string, expectedReviewCount: number) =>
      a.mutation(api.trainer.recordReview, {
        ref,
        rating: "again",
        mode: "due",
        recallMs: 1500,
        clientReviewId,
        expectedReviewCount,
        day: today(),
      });

    await answer("answer-one", 0);
    await answer("answer-two", 1);
    await expect(
      a.mutation(api.trainer.undoReview, { clientReviewId: "answer-one" }),
    ).rejects.toThrow(/no longer/);
    await a.mutation(api.trainer.undoReview, { clientReviewId: "answer-two" });
    await a.mutation(api.trainer.undoReview, { clientReviewId: "answer-one" });

    expect(await requireProgress(caseIds[0])).toEqual(before);
    const [stats] = await t.run((ctx) => ctx.db.query("algorithmDailyStats").collect());
    expect(stats).toMatchObject({ reviews: 0, spacedReviews: 0, limitedReviews: 0 });
  });

  it("times recognition only on real recalls, and undo takes the time back", async () => {
    const { a, caseIds, requireProgress, patch } = await setup();
    const [caseId] = caseIds;
    await a.mutation(api.trainer.startLearning, { ref: caseRef(caseId), day: today() });
    let n = 0;
    const answer = async (rating: Rating, recallMs: number) => {
      const clientReviewId = `timed-${n++}-padding`;
      await a.mutation(api.trainer.recordReview, {
        ref: caseRef(caseId),
        rating,
        mode: "due",
        recallMs,
        clientReviewId,
        expectedReviewCount: (await requireProgress(caseId)).reviewCount,
        day: today(),
      });
      return clientReviewId;
    };
    const dueForReview = () =>
      patch(caseId, { learningStage: "reviewing", nextReviewDate: T0 - DAY_MS, stability: 5 });

    // Straight after the introduction the case has just been seen.
    await answer("good", 1500);
    expect((await requireProgress(caseId)).recallTimes).toBeUndefined();

    await dueForReview();
    await answer("again", 4000);
    expect((await requireProgress(caseId)).recallTimes).toBeUndefined();

    await dueForReview();
    const timed = await answer("good", 1200);
    expect((await requireProgress(caseId)).recallTimes).toEqual([1200]);
    const view = await a.query(api.trainerViews.getCase, { slug: "t-perm", setSlug: "pll", day: today() });
    expect(view?.progress?.recognition).toEqual({ medianMs: null, samples: 1, slow: false });

    await a.mutation(api.trainer.undoReview, { clientReviewId: timed });
    expect((await requireProgress(caseId)).recallTimes).toBeUndefined();
  });

  it("does not let extra practice move the schedule", async () => {
    const { a, caseIds, review, requireProgress } = await setup();
    await a.mutation(api.trainer.markKnown, { refs: [caseRef(caseIds[0])], day: today() });
    const before = await requireProgress(caseIds[0]);
    await review(caseIds[0], "easy");
    const after = await requireProgress(caseIds[0]);
    expect(after.nextReviewDate).toBe(before.nextReviewDate);
    expect(after.stability).toBe(before.stability);
  });

  it("rejects a day that isn't today", async () => {
    const { a, caseIds } = await setup();
    const day = localDay(new Date(T0 + 5 * DAY_MS));
    const ref = caseRef(caseIds[0]);
    await expect(a.mutation(api.trainer.startLearning, { ref, day })).rejects.toThrow(/date/);
    await expect(
      a.query(api.trainerViews.getToday, { day: { ...day, end: day.start } }),
    ).rejects.toThrow(/Invalid date/);
  });

  it("works on a row written before the migration", async () => {
    const { t, a, userAId, caseIds, algIds, review, requireProgress } = await setup();
    await t.run((ctx) =>
      ctx.db.insert("userAlgorithmProgress", {
        userId: userAId,
        caseId: caseIds[0],
        preferredAlgId: algIds[0],
        learningStage: "reviewing",
        easeFactor: 2.5,
        interval: 10,
        nextReviewDate: T0 - DAY_MS,
        reviewCount: 4,
        lapseCount: 0,
        recognitionTimes: [],
        executionTimes: [],
        accuracyRate: 75,
        firstLearnedAt: T0 - 30 * DAY_MS,
        lastReviewedAt: T0 - 11 * DAY_MS,
        createdAt: T0 - 30 * DAY_MS,
      }),
    );
    const set = await a.query(api.trainerViews.getLibrary, { day: today() });
    expect(set?.sets[0].counts).toMatchObject({ started: 1, due: 1 });
    await review(caseIds[0], "good");
    const row = await requireProgress(caseIds[0]);
    expect(row.accuracyRate).toBe(80);
    expect(row.interval).toBeGreaterThan(10);
  });
});

describe("already known", () => {
  it("undo removes a case that was new", async () => {
    const { a, caseIds, progress } = await setup();
    const refs = caseIds.map(caseRef);
    const { marked } = await a.mutation(api.trainer.markKnown, { refs, day: today() });
    expect(marked).toHaveLength(5);
    expect((await progress(caseIds[0]))?.learningStage).toBe("reviewing");
    expect(await a.mutation(api.trainer.undoKnown, { refs: marked })).toEqual({ restored: 5 });
    expect(await progress(caseIds[0])).toBeNull();
  });

  it("undo restores a case that was being learned, exactly", async () => {
    const { a, caseIds, review, requireProgress } = await setup();
    const ref = caseRef(caseIds[0]);
    await a.mutation(api.trainer.startLearning, { ref, day: today() });
    await review(caseIds[0], "good");
    const before = await requireProgress(caseIds[0]);
    await a.mutation(api.trainer.markKnown, { refs: [ref], day: today() });
    expect((await requireProgress(caseIds[0])).learningStage).toBe("reviewing");
    await a.mutation(api.trainer.undoKnown, { refs: [ref] });
    expect(await requireProgress(caseIds[0])).toEqual(before);
  });

  it("is no longer undoable after a review, but can be reset", async () => {
    const { a, caseIds, review, progress } = await setup();
    const ref = caseRef(caseIds[0]);
    await a.mutation(api.trainer.markKnown, { refs: [ref], day: today() });
    goToDay(7);
    await review(caseIds[0], "good");
    expect(await a.mutation(api.trainer.undoKnown, { refs: [ref] })).toEqual({ restored: 0 });
    await a.mutation(api.trainer.resetProgress, { ref, day: today() });
    expect(await progress(caseIds[0])).toBeNull();
  });

  it("never touches a case already in review", async () => {
    const { a, caseIds, patch, requireProgress } = await setup();
    const ref = caseRef(caseIds[0]);
    await a.mutation(api.trainer.markKnown, { refs: [ref], day: today() });
    await patch(caseIds[0], { learningStage: "mastered" });
    expect((await a.mutation(api.trainer.markKnown, { refs: [ref], day: today() })).marked).toEqual([]);
    expect((await requireProgress(caseIds[0])).learningStage).toBe("mastered");
  });
});

describe("practice modes", () => {
  it("each select different algorithms", async () => {
    const { a, caseIds, patch } = await setup();
    const [due, weak, steady] = caseIds;
    await a.mutation(api.trainer.markKnown, { refs: [due, weak, steady].map(caseRef), day: today() });
    await patch(due, { nextReviewDate: T0 });
    await patch(weak, { recentRatings: ["again", "again"], lapseCount: 2 });

    const names = async (
      mode: "due" | "learn" | "weak" | "revision" | "custom",
      extra: { setSlug?: string; caseIds?: string[] } = {},
    ) =>
      (
        await a.query(api.trainerViews.getPracticeQueue, { mode, day: today(), ...extra })
      )?.items.map((i) => i.name).sort();

    expect(await names("due")).toEqual(["T Perm"]);
    expect(await names("weak")).toEqual(["Y Perm"]);
    expect(await names("learn")).toEqual(["E Perm", "F Perm"]);
    expect(await names("revision", { setSlug: "pll" })).toEqual(["Na Perm", "T Perm", "Y Perm"]);
    expect(await names("custom", { caseIds: [steady, steady, "not-an-id"] })).toEqual(["Na Perm"]);
  });

  it("respects the daily limits", async () => {
    const { a, t, userAId } = await setup();
    const { caseIds } = await seedSet(t, {
      slug: "oll",
      names: Array.from({ length: 12 }, (_, i) => `OLL ${i + 28}`),
    });
    await a.mutation(api.trainer.updateLimits, { newPerDay: 1, reviewsPerDay: 5 });
    await a.mutation(api.trainer.markKnown, { refs: caseIds.slice(0, 8).map(caseRef), day: today() });
    await t.run(async (ctx) => {
      for (const row of await ctx.db.query("userAlgorithmProgress").collect()) {
        if (row.userId === userAId) await ctx.db.patch(row._id, { nextReviewDate: T0 });
      }
    });
    const view = await a.query(api.trainerViews.getToday, { day: today() });
    expect(view?.due).toEqual({ now: 5, total: 8 });
    expect(view?.learn).toEqual({ now: 0, pausedByBacklog: true });
    const all = await a.query(api.trainerViews.getPracticeQueue, {
      mode: "due",
      day: today(),
      ignoreLimit: true,
    });
    expect(all?.items).toHaveLength(8);
    await expect(
      a.mutation(api.trainer.updateLimits, { newPerDay: 99, reviewsPerDay: 5 }),
    ).rejects.toThrow(/whole number/);
  });

  it("starts a beginner on the starter cases and follows a chosen focus", async () => {
    const { a, t } = await setup();
    const { setId } = await seedSet(t, { slug: "coll", names: ["AS1"] });
    const first = await a.query(api.trainerViews.getToday, { day: today() });
    expect(first?.recommendation.kind).toBe("learn");
    expect(first?.focus?.name).toBe("PLL starter cases");
    expect(first?.focus?.nextUp.map((n) => n.name)).toEqual(["T Perm", "Y Perm"]);

    await a.mutation(api.trainer.setFocus, {
      focus: { kind: "set", setId, starterOnly: false },
    });
    const next = await a.query(api.trainerViews.getToday, { day: today() });
    expect(next?.focus?.nextUp.map((n) => n.name)).toEqual(["AS1"]);
  });

  it("checks a newly chosen algorithm today", async () => {
    const { a, caseIds, algIds, requireProgress } = await setup();
    await a.mutation(api.trainer.markKnown, { refs: [caseRef(caseIds[0])], day: today() });
    const change = { caseId: caseIds[0], algorithmId: algIds[1] };
    expect(await a.mutation(api.trainer.changeAlgorithm, change)).toEqual({ reviewToday: true });
    expect((await requireProgress(caseIds[0])).nextReviewDate).toBe(T0);
    await expect(
      a.mutation(api.trainer.changeAlgorithm, { caseId: caseIds[0], algorithmId: algIds[2] }),
    ).rejects.toThrow(/not found/);
  });
});

describe("custom sets", () => {
  async function withCustom() {
    const ctx = await setup();
    const setId = await ctx.a.mutation(api.algorithms.createCustomSet, {
      name: "Mine",
      caseIds: [ctx.caseIds[0]],
    });
    const algorithmId = await ctx.a.mutation(api.algorithms.addCustomAlgorithmToSet, {
      setId,
      name: "My alg",
      notation: "R U2 R'",
      notes: "thumb up",
    });
    return { ...ctx, customSetId: setId, ref: { kind: "custom" as const, customSetId: setId, algorithmId } };
  }

  it("schedules user-written algorithms with the same engine", async () => {
    const { a, t, ref, customSetId } = await withCustom();
    await a.mutation(api.trainer.setFocus, { focus: { kind: "custom", customSetId } });
    const learn = await a.query(api.trainerViews.getPracticeQueue, { mode: "learn", day: today() });
    expect(learn?.items.map((i) => i.name)).toEqual(["T Perm", "My alg"]);

    await a.mutation(api.trainer.startLearning, { ref, day: today() });
    const due = await a.query(api.trainerViews.getPracticeQueue, { mode: "due", day: today() });
    expect(due?.items.map((i) => i.name)).toEqual(["My alg"]);

    await a.mutation(api.algorithms.removeCustomAlgorithmFromSet, {
      setId: customSetId,
      algorithmId: ref.algorithmId,
    });
    expect(await t.run((ctx) => ctx.db.query("userAlgorithmProgress").collect())).toEqual([]);
  });

  it("shares progress with the predefined set", async () => {
    const { a, caseIds, customSetId } = await withCustom();
    await a.mutation(api.trainer.startLearning, { ref: caseRef(caseIds[0]), day: today() });
    const view = await a.query(api.trainerViews.getCustomSet, { setId: customSetId, day: today() });
    expect(view?.counts).toMatchObject({ total: 2, started: 1 });
    const set = await a.query(api.trainerViews.getSet, { slug: "pll", day: today() });
    expect(set?.counts.started).toBe(1);
  });

  it("imports its own export", async () => {
    const { a, t, customSetId } = await withCustom();
    const library = await a.query(api.trainerViews.getLibrary, { day: today() });
    const source = library?.customSets.find((s) => s._id === customSetId);
    if (!source) throw new Error("expected the set");
    const { setId, skipped } = await a.mutation(api.algorithms.importCustomSet, {
      data: {
        name: source.name,
        description: source.description,
        caseIds: [...source.caseIds, "gone"],
        customAlgorithms: source.customAlgorithms,
        exportedAt: new Date().toISOString(),
        version: "1.0",
      },
    });
    expect(skipped).toBe(1);
    const copy = await t.run((ctx) => ctx.db.get(setId));
    expect(copy?.caseIds).toEqual(source.caseIds);
    expect(copy?.customAlgorithms?.[0]).toMatchObject({ name: "My alg", notes: "thumb up" });
    expect(copy?.customAlgorithms?.[0].id).not.toBe(source.customAlgorithms[0].id);
  });

  it("exports with the user's own algorithm, and only sets they can read", async () => {
    const { a, b, t, caseIds, algIds, customSetId } = await withCustom();
    await a.mutation(api.trainer.startLearning, {
      ref: caseRef(caseIds[0]),
      preferredAlgId: algIds[1],
      day: today(),
    });
    const library = await a.query(api.trainerViews.getSetForExport, { setSlug: "pll" });
    expect(library?.algorithms).toHaveLength(5);
    expect(library?.algorithms[0]).toMatchObject({
      name: "T Perm",
      notation: "L' U' L U",
      caseId: caseIds[0],
    });
    const visitor = await t.query(api.trainerViews.getSetForExport, { setSlug: "pll" });
    expect(visitor?.algorithms[0].notation).toBe("R U R' U'");

    const own = await a.query(api.trainerViews.getSetForExport, { customSetId });
    expect(own?.algorithms.map((x) => [x.name, x.notes, x.caseId !== null])).toEqual([
      ["T Perm", null, true],
      ["My alg", "thumb up", false],
    ]);
    expect(await b.query(api.trainerViews.getSetForExport, { customSetId })).toBeNull();
    expect(await a.query(api.trainerViews.getSetForExport, { setSlug: "nope" })).toBeNull();
    expect(await a.query(api.trainerViews.getSetForExport, {})).toBeNull();
  });

  it("limits what can be imported", async () => {
    const { a } = await withCustom();
    const data = (customAlgorithms: Array<{ name: string; notation: string }>, name = "X") => ({
      data: { name, caseIds: [], customAlgorithms },
    });
    const alg = { name: "a", notation: "R" };
    await expect(
      a.mutation(api.algorithms.importCustomSet, data(Array.from({ length: 601 }, () => alg))),
    ).rejects.toThrow(/up to 600/);
    await expect(a.mutation(api.algorithms.importCustomSet, data([alg], " "))).rejects.toThrow(/name/);
  });

  it("keeps private sets private and lets visitors copy public ones", async () => {
    const { a, b, t, userBId, customSetId, ref } = await withCustom();
    const read = () => b.query(api.trainerViews.getCustomSet, { setId: customSetId, day: today() });
    expect(await read()).toBeNull();
    await expect(b.mutation(api.algorithms.copyCustomSet, { setId: customSetId })).rejects.toThrow();

    await a.mutation(api.algorithms.updateCustomSet, {
      setId: customSetId,
      name: "Mine",
      description: "",
      isPublic: true,
    });
    expect((await read())?.isOwner).toBe(false);
    await expect(b.mutation(api.trainer.startLearning, { ref, day: today() })).rejects.toThrow();
    const copyId = await b.mutation(api.algorithms.copyCustomSet, { setId: customSetId });
    expect((await t.run((ctx) => ctx.db.get(copyId)))?.userId).toBe(userBId);
  });

  it("only the owner can change a set", async () => {
    const { b, customSetId, caseIds } = await withCustom();
    await expect(
      b.mutation(api.algorithms.deleteCustomSet, { setId: customSetId }),
    ).rejects.toThrow(/Not authorized/);
    await expect(
      b.mutation(api.algorithms.addCasesToCustomSet, { setId: customSetId, caseIds }),
    ).rejects.toThrow(/Not authorized/);
  });
});

describe("isolation", () => {
  it("requires a session and never mixes users", async () => {
    const { t, a, b, caseIds } = await setup();
    const ref = caseRef(caseIds[0]);
    await expect(t.mutation(api.trainer.startLearning, { ref, day: today() })).rejects.toThrow(
      /Not authenticated/,
    );
    expect(await t.query(api.trainerViews.getToday, { day: today() })).toBeNull();

    await a.mutation(api.trainer.startLearning, { ref, day: today() });
    await a.mutation(api.trainer.recordReview, {
      ref,
      rating: "good",
      mode: "learn",
      clientReviewId: "users-own-answer",
      expectedReviewCount: 0,
      day: today(),
    });
    expect((await b.query(api.trainerViews.getToday, { day: today() }))?.learned).toBe(0);
    await expect(
      b.mutation(api.trainer.undoReview, { clientReviewId: "users-own-answer" }),
    ).rejects.toThrow();
  });

  it("opens the right case when slugs repeat, and null when there is none", async () => {
    const { t, a } = await setup();
    await seedSet(t, { slug: "coll", names: ["AS1"] });
    await seedSet(t, { slug: "cll-2x2", names: ["AS1"] });
    const open = (slug: string, setSlug?: string) =>
      a.query(api.trainerViews.getCase, { slug, setSlug, day: today() });
    expect((await open("as1", "cll-2x2"))?.set.slug).toBe("cll-2x2");
    expect((await open("as1", "coll"))?.set.slug).toBe("coll");
    expect(await open("missing")).toBeNull();
    expect(await a.query(api.trainerViews.getSet, { slug: "missing", day: today() })).toBeNull();
    expect(
      await a.query(api.trainerViews.getCustomSet, { setId: "missing", day: today() }),
    ).toBeNull();
  });
});

describe("progress view and notifications", () => {
  it("reports real recall, streak, forecast and weak algorithms", async () => {
    const { a, caseIds, review } = await setup();
    await a.mutation(api.trainer.markKnown, { refs: caseIds.slice(0, 2).map(caseRef), day: today() });
    goToDay(6);
    await review(caseIds[0], "good");
    goToDay(7);
    await review(caseIds[0], "good");
    await review(caseIds[1], "again");

    const view = await a.query(api.trainerViews.getProgress, { day: today() });
    expect(view?.recall).toEqual({ rate: 0.5, reviews: 2 });
    expect(view?.streak).toEqual({ current: 2, longest: 2, activeToday: true });
    expect(view?.forecast[0]).toBe(1);
    expect(view?.weakest).toMatchObject([{ name: "Y Perm", reason: "Missed on the last try" }]);
  });

  it("a dismissal ends at the next review", async () => {
    const { a, userAId, caseIds, review, requireProgress } = await setup();
    await a.mutation(api.trainer.markKnown, { refs: [caseRef(caseIds[0])], day: today() });
    goToDay(7);
    const { _id: progressId } = await requireProgress(caseIds[0]);
    const count = async () => (await a.query(api.trainerViews.getReviewNotifications, {})).length;
    expect(await count()).toBe(1);
    await a.mutation(api.users.dismissNotification, { userId: userAId, progressId });
    expect(await count()).toBe(0);
    vi.setSystemTime(Date.now() + 1000);
    await review(caseIds[0], "again");
    expect(await count()).toBe(1);
  });
});

describe("migration", () => {
  it("corrects a set's case count", async () => {
    const { t, setId } = await setup();
    await t.run((ctx) => ctx.db.patch(setId, { caseCount: 9 }));
    const run = () => t.mutation(internal.trainerMigrations.recountSets, {});
    expect((await run()).corrected).toEqual(["PLL: 9 -> 5"]);
    expect((await run()).corrected).toEqual([]);
  });

  it("keeps schedules, rebuilds activity, and is safe to run twice", async () => {
    const { t, a, userAId, setId, caseIds, algIds, requireProgress } = await setup();
    await t.run(async (ctx) => {
      await ctx.db.insert("userAlgorithmProgress", {
        userId: userAId,
        caseId: caseIds[0],
        preferredAlgId: algIds[0],
        learningStage: "mastered",
        easeFactor: 2.8,
        interval: 25,
        nextReviewDate: T0 + DAY_MS,
        reviewCount: 9,
        lapseCount: 1,
        recognitionTimes: [900],
        executionTimes: [],
        accuracyRate: 90,
        firstLearnedAt: T0 - 60 * DAY_MS,
        lastReviewedAt: T0 - 24 * DAY_MS,
        masteredAt: T0 - 24 * DAY_MS,
        createdAt: T0 - 60 * DAY_MS,
      });
      await ctx.db.insert("algorithmPracticeSessions", {
        userId: userAId,
        sessionType: "drill",
        casesReviewed: 10,
        accuracyRate: 80,
        duration: 1000,
        createdAt: T0 - DAY_MS,
      });
    });
    const before = await requireProgress(caseIds[0]);
    for (let run = 0; run < 2; run++) {
      await t.mutation(internal.trainerMigrations.backfillProgress, {});
      await t.mutation(internal.trainerMigrations.backfillDailyStats, {});
    }
    expect(await requireProgress(caseIds[0])).toMatchObject({ ...before, setId, stability: 25 });
    const view = await a.query(api.trainerViews.getProgress, { day: today() });
    expect(view?.mastered).toBe(1);
    expect(view?.activity).toHaveLength(1);
    expect(view?.activity[0].count).toBe(10);
  });
});

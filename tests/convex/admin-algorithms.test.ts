import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { catalogBatches, parseCatalogFile } from "../../lib/algorithms/catalog-file";
import { DAY_MS, localDay } from "../../lib/algorithms/day";
import { asAdmin, asUser, makeConvex, seedPair, seedUser } from "../setup/convex";
import { adminProfile } from "../fixtures/users";

async function setup() {
  const t = makeConvex();
  const { userAId, userBId } = await seedPair(t);
  const adminId = await seedUser(t, adminProfile);
  const admin = asAdmin(t, adminId);
  const setId = await admin.mutation(api.adminAlgorithms.createSet, {
    name: "PLL",
    slug: "pll",
    category: "CFOP",
    description: "Permute",
    difficulty: "intermediate",
    puzzleType: "3x3x3",
    order: 1,
    isPublished: true,
  });
  const addCase = (caseName: string, notation: string) =>
    admin.mutation(api.adminAlgorithms.createCase, {
      setId,
      caseName,
      slug: caseName.toLowerCase().replace(/\s/g, "-"),
      notation,
      recognition: ["tip"],
      difficulty: 4,
      frequency: 3,
    });
  const tPerm = await addCase("T Perm", "R U R'");
  const yPerm = await addCase("Y Perm", "F R U'");
  const learn = (userId: Id<"users">, caseId: Id<"algorithmCases">) =>
    asUser(t, userId).mutation(api.trainer.startLearning, {
      ref: { kind: "case", caseId },
      day: localDay(new Date()),
    });
  return { t, admin, adminId, userAId, userBId, setId, tPerm, yPerm, addCase, learn };
}

describe("access", () => {
  it("is admin only", async () => {
    const { t, userAId, setId, tPerm } = await setup();
    const user = asUser(t, userAId);
    await expect(user.query(api.adminAlgorithms.getAnalytics, {})).rejects.toThrow(/Not authorized/);
    await expect(user.query(api.adminAlgorithms.getCatalog, {})).rejects.toThrow(/Not authorized/);
    await expect(user.mutation(api.adminAlgorithms.deleteSet, { setId })).rejects.toThrow(/Not authorized/);
    await expect(
      t.mutation(api.adminAlgorithms.deleteCase, { caseId: tPerm }),
    ).rejects.toThrow(/Not authenticated/);
  });
});

describe("analytics", () => {
  it("counts people, not the algorithms they started", async () => {
    const { admin, userAId, userBId, tPerm, yPerm, learn } = await setup();
    await learn(userAId, tPerm);
    await learn(userAId, yPerm);
    await learn(userBId, tPerm);

    const stats = await admin.query(api.adminAlgorithms.getAnalytics, {});
    expect(stats).toMatchObject({ learners: 2, activeThisWeek: 2, started: 3, dueNow: 3 });
    expect(stats.popularSets).toMatchObject([{ name: "PLL", learners: 2 }]);
    expect(stats.weeklyStarts.map((w) => w.count).reduce((a, b) => a + b)).toBe(3);
    expect(await admin.query(api.adminAlgorithms.listSets, {})).toMatchObject([
      { learners: 2, started: 3, actualCaseCount: 2 },
    ]);
  });

  it("reports recall, modes and forgotten cases from enough learners", async () => {
    const { t, admin, adminId, userAId, userBId, tPerm, yPerm, learn } = await setup();
    for (const userId of [userAId, userBId, adminId]) await learn(userId, tPerm);
    await learn(userAId, yPerm);
    await t.run(async (ctx) => {
      for (const row of await ctx.db.query("userAlgorithmProgress").collect()) {
        if (row.userId !== userBId) await ctx.db.patch(row._id, { lapseCount: 2 });
      }
      const day = (daysAgo: number) =>
        new Date(Date.now() - daysAgo * DAY_MS).toISOString().slice(0, 10);
      const counters = { userId: userAId, reviews: 10, correct: 9, limitedReviews: 0, newLearned: 0 };
      await ctx.db.insert("algorithmDailyStats", { ...counters, dayKey: day(10), spacedReviews: 4, spacedCorrect: 3 });
      await ctx.db.insert("algorithmDailyStats", { ...counters, dayKey: day(60), spacedReviews: 50, spacedCorrect: 0 });
    });
    await asUser(t, userAId).mutation(api.trainer.recordSession, {
      mode: "weak",
      casesReviewed: 3,
      accuracyRate: 50,
      durationMs: 1000,
    });

    const stats = await admin.query(api.adminAlgorithms.getAnalytics, {});
    expect(stats.recall).toEqual({ rate: 0.75, reviews: 4 });
    expect(stats.sessionsByMode).toEqual([{ mode: "weak", count: 1 }]);
    // Y Perm was forgotten too, but by its only learner.
    expect(stats.forgotten).toMatchObject([{ caseName: "T Perm", learners: 3, forgot: 2 }]);
  });
});

describe("the recommended algorithm", () => {
  it("is created with the case and always exists exactly once", async () => {
    const { t, admin, userAId, tPerm, learn } = await setup();
    const read = async () => ({
      stored: (await t.run((ctx) => ctx.db.get(tPerm)))?.setupMoves,
      list: await admin.query(api.adminAlgorithms.listAlgorithms, { caseId: tPerm }),
    });
    expect((await read()).list).toMatchObject([{ notation: "R U R'", isDefault: true, moveCount: 3 }]);
    await learn(userAId, tPerm);

    const better = await admin.mutation(api.adminAlgorithms.createAlgorithm, {
      caseId: tPerm,
      notation: " L U L' ",
      isDefault: true,
    });
    let state = await read();
    expect(state.stored).toBe("L U L'");
    expect(state.list.filter((a) => a.isDefault).map((a) => a._id)).toEqual([better]);

    await admin.mutation(api.adminAlgorithms.updateAlgorithm, {
      algorithmId: better,
      notation: "L U2 L'",
      fingerTricks: "",
      isDefault: false,
    });
    expect((await read()).stored).toBe("L U2 L'");

    // The learner was on the original; deleting it moves them to the recommended one.
    const original = state.list.find((a) => !a.isDefault);
    if (!original) throw new Error("expected the original");
    expect(original.usedBy).toBe(1);
    await admin.mutation(api.adminAlgorithms.deleteAlgorithm, { algorithmId: original._id });
    state = await read();
    expect(state.list).toMatchObject([{ _id: better, isDefault: true, usedBy: 1 }]);
    await expect(
      admin.mutation(api.adminAlgorithms.deleteAlgorithm, { algorithmId: better }),
    ).rejects.toThrow(/at least one/);
  });

  it("is what learners see when adding or importing, not the stored copy", async () => {
    const { t, admin, userAId, tPerm } = await setup();
    await t.run((ctx) => ctx.db.patch(tPerm, { setupMoves: "stale moves" }));
    const library = await asUser(t, userAId).query(api.algorithms.getAllCasesForCustomSets, {});
    expect(library.find((c) => c._id === tPerm)?.defaultAlgorithm).toBe("R U R'");
    expect(await admin.query(api.adminAlgorithms.listCases, { setId: (await t.run((ctx) => ctx.db.get(tPerm)))!.setId }))
      .toMatchObject([
        { caseName: "T Perm", recommended: "R U R'", effectiveStarter: true, effectiveGroup: "Adjacent corner swap" },
        { caseName: "Y Perm" },
      ]);
  });
});

describe("cases", () => {
  it("go to the end of the set and keep its count right", async () => {
    const { t, admin, setId, tPerm, yPerm, addCase } = await setup();
    const order = async (id: Id<"algorithmCases">) => (await t.run((ctx) => ctx.db.get(id)))?.order;
    expect([await order(tPerm), await order(yPerm)]).toEqual([1, 2]);
    await expect(addCase("T Perm", "R")).rejects.toThrow(/slug/);
    await admin.mutation(api.adminAlgorithms.deleteCase, { caseId: tPerm });
    expect((await t.run((ctx) => ctx.db.get(setId)))?.caseCount).toBe(1);
    expect(await t.run((ctx) => ctx.db.query("algorithms").collect())).toHaveLength(1);
  });

  it("can override and restore the starter default", async () => {
    const { admin, setId, tPerm } = await setup();
    const update = (isStarter: boolean | null) =>
      admin.mutation(api.adminAlgorithms.updateCase, {
        caseId: tPerm,
        caseName: "T Perm",
        slug: "t-perm",
        recognition: [],
        difficulty: 4,
        frequency: 3,
        order: 1,
        group: null,
        isStarter,
      });
    const starter = async () =>
      (await admin.query(api.adminAlgorithms.listCases, { setId }))[0].effectiveStarter;
    await update(false);
    expect(await starter()).toBe(false);
    await update(null);
    expect(await starter()).toBe(true);
  });
});

describe("catalogue files", () => {
  const importInto = async (admin: ReturnType<typeof asAdmin>, text: string) => {
    const totals = { created: 0, updated: 0, errors: [] as string[] };
    for (const batch of catalogBatches(parseCatalogFile(text), 2)) {
      const result = await admin.mutation(api.adminAlgorithms.importCatalogBatch, batch);
      for (const kind of ["sets", "cases", "algorithms"] as const) {
        totals.created += result[kind].created;
        totals.updated += result[kind].updated;
      }
      totals.errors.push(...result.errors);
    }
    return totals;
  };

  it("restore an export elsewhere, completely, and twice without duplicates", async () => {
    const source = await setup();
    await source.admin.mutation(api.adminAlgorithms.createAlgorithm, {
      caseId: source.tPerm,
      notation: "L U L'",
      fingerTricks: "push",
      isDefault: true,
    });
    await source.admin.mutation(api.adminAlgorithms.updateCase, {
      caseId: source.yPerm,
      caseName: "Y Perm",
      slug: "y-perm",
      recognition: ["two bars"],
      difficulty: 7,
      frequency: 2,
      order: 2,
      group: "Mine",
      isStarter: false,
    });
    const exported = await source.admin.query(api.adminAlgorithms.getCatalog, {});
    const text = JSON.stringify(exported);

    const t = makeConvex();
    const admin = asAdmin(t, await seedUser(t, adminProfile));
    expect(await importInto(admin, text)).toEqual({ created: 6, updated: 0, errors: [] });
    expect(await importInto(admin, text)).toEqual({ created: 0, updated: 6, errors: [] });

    const withoutIds = (value: unknown) =>
      JSON.parse(JSON.stringify(value, (key, v) => (key === "id" ? undefined : v)));
    const restored = await admin.query(api.adminAlgorithms.getCatalog, {});
    expect(withoutIds(restored)).toEqual(withoutIds(exported));
  });

  it("replace a set with a file: preview first, then remove what it leaves out", async () => {
    const { t, admin, userAId, userBId, setId, tPerm, addCase, learn } = await setup();
    const oldAlg = await admin.mutation(api.adminAlgorithms.createAlgorithm, {
      caseId: tPerm,
      notation: "L U L'",
      isDefault: false,
    });
    const extra = await addCase("Z Perm", "M2 U M2");
    await learn(userAId, tPerm);
    await asUser(t, userAId).mutation(api.trainer.changeAlgorithm, { caseId: tPerm, algorithmId: oldAlg });
    await learn(userBId, extra);

    const file = {
      cases: [
        { setSlug: "pll", caseName: "T Perm", slug: "t-perm" },
        { setSlug: "pll", caseName: "Y Perm", slug: "y-perm" },
      ],
      algorithms: [
        { setSlug: "pll", caseSlug: "t-perm", notation: "R U R'" },
        { setSlug: "pll", caseSlug: "t-perm", notation: "R' U' R" },
        { setSlug: "pll", caseSlug: "y-perm", notation: "F R U'" },
      ],
    };
    await expect(asUser(t, userAId).query(api.adminAlgorithms.previewReplace, file)).rejects.toThrow(
      /Not authorized/,
    );
    const preview = await admin.query(api.adminAlgorithms.previewReplace, file);
    expect(preview).toMatchObject({
      sets: ["PLL"],
      cases: [{ caseName: "Z Perm", learners: 1 }],
      algorithms: [{ caseName: "T Perm", notation: "L U L'", learners: 1 }],
    });

    // A file whose algorithm for Y Perm hasn't been imported would remove its only one:
    // that case is skipped instead of left empty.
    const notImported = {
      cases: [...file.cases, { setSlug: "pll", caseName: "Z Perm", slug: "z-perm" }],
      algorithms: [
        { setSlug: "pll", caseSlug: "t-perm", notation: "R U R'" },
        { setSlug: "pll", caseSlug: "t-perm", notation: "L U L'" },
        { setSlug: "pll", caseSlug: "y-perm", notation: "F R U2" },
        { setSlug: "pll", caseSlug: "z-perm", notation: "M2 U M2" },
      ],
    };
    expect(await admin.mutation(api.adminAlgorithms.applyReplace, notImported)).toEqual({
      casesRemoved: 0,
      algorithmsRemoved: 0,
      skipped: [expect.stringContaining("Y Perm")],
    });

    for (const batch of catalogBatches(parseCatalogFile(JSON.stringify({
      cases: file.cases.map((c) => ({ ...c, setupMoves: "R" })),
      algorithms: file.algorithms,
    })))) {
      await admin.mutation(api.adminAlgorithms.importCatalogBatch, batch);
    }
    expect(await admin.mutation(api.adminAlgorithms.applyReplace, file)).toEqual({
      casesRemoved: 1,
      algorithmsRemoved: 1,
      skipped: [],
    });

    const after = await t.run(async (ctx) => ({
      set: await ctx.db.get(setId),
      extra: await ctx.db.get(extra),
      tAlgorithms: (
        await ctx.db
          .query("algorithms")
          .withIndex("by_case", (q) => q.eq("caseId", tPerm))
          .collect()
      ).map((a) => ({ id: a._id, notation: a.notation, isDefault: a.isDefault })),
      progress: await ctx.db.query("userAlgorithmProgress").collect(),
    }));
    expect(after.set?.caseCount).toBe(2);
    expect(after.extra).toBeNull();
    expect(after.tAlgorithms.map((a) => a.notation).sort()).toEqual(["R U R'", "R' U' R"]);
    const recommended = after.tAlgorithms.find((a) => a.isDefault);
    expect(after.progress).toHaveLength(1);
    expect(after.progress[0].preferredAlgId).toBe(recommended?.id);
    expect(await admin.query(api.adminAlgorithms.previewReplace, file)).toMatchObject({
      cases: [],
      algorithms: [],
    });
  });

  it("report orphans and refuse oversized batches", async () => {
    const { admin } = await setup();
    const result = await importInto(
      admin,
      '{"cases":[{"setSlug":"nope","caseName":"A","setupMoves":"R"}],"algorithms":[{"setSlug":"pll","caseSlug":"nope","notation":"R"}]}',
    );
    expect(result.errors).toHaveLength(2);
    await expect(
      admin.mutation(api.adminAlgorithms.importCatalogBatch, {
        sets: [],
        cases: [],
        algorithms: Array.from({ length: 201 }, () => ({ notation: "R" })),
      }),
    ).rejects.toThrow(/at most/);
  });
});

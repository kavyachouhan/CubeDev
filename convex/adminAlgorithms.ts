import { v } from "convex/values";
import { mutation, query } from "./adminAuth";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { caseSlug, describeCase, setSlug } from "./trainerModel";
import { DAY_MS } from "../lib/algorithms/day";

/*
 * The admin algorithms console. A case's recommended algorithm is the source
 * of truth: the case's own `setupMoves` is a copy kept for cases that somehow
 * have no algorithm, and is only ever written by `syncRecommended`.
 */

/** A case needs this many learners before its forgetting rate means anything. */
const MIN_LEARNERS_TO_RANK = 3;
const MAX_IMPORT_BATCH = 200;

const difficultyValidator = v.union(
  v.literal("beginner"),
  v.literal("intermediate"),
  v.literal("advanced"),
);

const slugify = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Fallback for callers that don't send a count; repeats aren't multiplied out. */
function countMoves(notation: string): number {
  return notation
    .replace(/\/\/.*$/gm, "")
    .replace(/[()[\],:]/g, " ")
    .split(/\s+/)
    .filter((move) => /[A-Za-z]/.test(move)).length;
}

async function caseAlgorithms(ctx: QueryCtx, caseId: Id<"algorithmCases">) {
  return await ctx.db
    .query("algorithms")
    .withIndex("by_case", (q) => q.eq("caseId", caseId))
    .collect();
}

async function caseProgress(ctx: QueryCtx, caseId: Id<"algorithmCases">) {
  return await ctx.db
    .query("userAlgorithmProgress")
    .withIndex("by_case", (q) => q.eq("caseId", caseId))
    .collect();
}

/**
 * Leaves exactly one recommended algorithm on a case and copies its moves to
 * the case. `preferredId` wins; otherwise the current one, then the most popular.
 */
async function syncRecommended(
  ctx: MutationCtx,
  caseId: Id<"algorithmCases">,
  preferredId?: Id<"algorithms">,
) {
  const algorithms = await caseAlgorithms(ctx, caseId);
  const recommended =
    algorithms.find((a) => a._id === preferredId) ??
    algorithms.find((a) => a.isDefault) ??
    [...algorithms].sort((a, b) => b.popularity - a.popularity)[0];
  if (!recommended) return;
  for (const algorithm of algorithms) {
    const isDefault = algorithm._id === recommended._id;
    if (algorithm.isDefault !== isDefault) await ctx.db.patch(algorithm._id, { isDefault });
  }
  await ctx.db.patch(caseId, { setupMoves: recommended.notation });
}

async function recountSet(ctx: MutationCtx, setId: Id<"algorithmSets">) {
  const cases = await ctx.db
    .query("algorithmCases")
    .withIndex("by_set", (q) => q.eq("setId", setId))
    .collect();
  await ctx.db.patch(setId, { caseCount: cases.length });
  return cases;
}

/** People, not progress rows: one person learning ten cases is one learner. */
const countLearners = (rows: Array<{ userId: Id<"users"> }>) =>
  new Set(rows.map((row) => row.userId)).size;

export const getAnalytics = query({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const weekAgo = now - 7 * DAY_MS;
    const monthAgoKey = new Date(now - 30 * DAY_MS).toISOString().slice(0, 10);
    const weekAgoKey = new Date(weekAgo).toISOString().slice(0, 10);

    const [sets, cases, progress, sessions] = await Promise.all([
      ctx.db.query("algorithmSets").collect(),
      ctx.db.query("algorithmCases").collect(),
      ctx.db
        .query("userAlgorithmProgress")
        .collect()
        .then((rows) => rows.filter((row) => row.learningStage !== "new")),
      ctx.db.query("algorithmPracticeSessions").collect(),
    ]);

    // Indexed per learner, so this never reads the whole daily history.
    const learnerIds = [...new Set(progress.map((row) => row.userId))];
    const recentDays = (
      await Promise.all(
        learnerIds.map((userId) =>
          ctx.db
            .query("algorithmDailyStats")
            .withIndex("by_user_day", (q) => q.eq("userId", userId).gte("dayKey", monthAgoKey))
            .collect(),
        ),
      )
    ).flat();
    const spaced = recentDays.reduce((sum, day) => sum + day.spacedReviews, 0);
    const spacedCorrect = recentDays.reduce((sum, day) => sum + day.spacedCorrect, 0);

    const modes = new Map<string, number>();
    for (const session of sessions) {
      if (session.createdAt < now - 30 * DAY_MS || !session.mode) continue;
      modes.set(session.mode, (modes.get(session.mode) ?? 0) + 1);
    }

    const byCase = new Map<Id<"algorithmCases">, Doc<"userAlgorithmProgress">[]>();
    for (const row of progress) {
      if (row.caseId) byCase.set(row.caseId, [...(byCase.get(row.caseId) ?? []), row]);
    }
    const setById = new Map(sets.map((set) => [set._id, set]));
    const forgotten = cases
      .flatMap((item) => {
        const rows = byCase.get(item._id) ?? [];
        const set = setById.get(item.setId);
        const forgot = rows.filter((row) => row.lapseCount > 0).length;
        if (!set || rows.length < MIN_LEARNERS_TO_RANK || forgot === 0) return [];
        return [
          {
            caseId: item._id,
            caseName: item.caseName,
            setId: set._id,
            setName: set.name,
            learners: rows.length,
            forgot,
            lapses: rows.reduce((sum, row) => sum + row.lapseCount, 0),
          },
        ];
      })
      .sort((a, b) => b.forgot / b.learners - a.forgot / a.learners || b.lapses - a.lapses)
      .slice(0, 8);

    const setOfCase = new Map(cases.map((item) => [item._id, item.setId]));
    const popularSets = sets
      .map((set) => ({
        setId: set._id,
        name: set.name,
        learners: countLearners(
          progress.filter((row) => row.caseId && setOfCase.get(row.caseId) === set._id),
        ),
      }))
      .filter((set) => set.learners > 0)
      .sort((a, b) => b.learners - a.learners)
      .slice(0, 5);

    return {
      publishedSets: sets.filter((set) => set.isPublished).length,
      draftSets: sets.filter((set) => !set.isPublished).length,
      totalCases: cases.length,
      learners: learnerIds.length,
      activeThisWeek: countLearners(
        recentDays.filter((day) => day.dayKey > weekAgoKey && day.reviews + day.newLearned > 0),
      ),
      started: progress.length,
      dueNow: progress.filter((row) => row.nextReviewDate <= now).length,
      recall: spaced > 0 ? { rate: spacedCorrect / spaced, reviews: spaced } : null,
      stages: {
        learning: progress.filter((row) => row.learningStage === "learning").length,
        reviewing: progress.filter((row) => row.learningStage === "reviewing").length,
        mastered: progress.filter((row) => row.learningStage === "mastered").length,
      },
      sessionsThisWeek: sessions.filter((session) => session.createdAt >= weekAgo).length,
      sessionsByMode: [...modes]
        .map(([mode, count]) => ({ mode, count }))
        .sort((a, b) => b.count - a.count),
      /** Algorithms started per week, oldest first. */
      weeklyStarts: Array.from({ length: 12 }, (_, index) => {
        const until = now - (11 - index) * 7 * DAY_MS;
        return {
          endsAt: until,
          count: progress.filter(
            (row) => row.firstLearnedAt > until - 7 * DAY_MS && row.firstLearnedAt <= until,
          ).length,
        };
      }),
      forgotten,
      minLearnersToRank: MIN_LEARNERS_TO_RANK,
      popularSets,
    };
  },
});

/** Every set, drafts included. */
export const listSets = query({
  args: {},
  handler: async (ctx) => {
    const sets = await ctx.db.query("algorithmSets").collect();
    const withStats = await Promise.all(
      sets.map(async (set) => {
        const cases = await ctx.db
          .query("algorithmCases")
          .withIndex("by_set", (q) => q.eq("setId", set._id))
          .collect();
        const progress = (
          await Promise.all(cases.map((item) => caseProgress(ctx, item._id)))
        ).flat();
        return {
          ...set,
          actualCaseCount: cases.length,
          learners: countLearners(progress),
          started: progress.length,
          mastered: progress.filter((row) => row.learningStage === "mastered").length,
        };
      }),
    );
    return withStats.sort((a, b) => a.order - b.order);
  },
});

export const listCases = query({
  args: { setId: v.id("algorithmSets") },
  handler: async (ctx, { setId }) => {
    const set = await ctx.db.get(setId);
    if (!set) return [];
    const cases = await ctx.db
      .query("algorithmCases")
      .withIndex("by_set_order", (q) => q.eq("setId", setId))
      .collect();
    return await Promise.all(
      cases.map(async (item) => {
        const [algorithms, progress] = await Promise.all([
          caseAlgorithms(ctx, item._id),
          caseProgress(ctx, item._id),
        ]);
        const described = describeCase(setSlug(set), item);
        return {
          ...item,
          // What learners see, after applying the catalogue defaults.
          effectiveGroup: described.group,
          effectiveStarter: described.isStarter,
          recommended: algorithms.find((a) => a.isDefault)?.notation ?? null,
          algorithmCount: algorithms.length,
          learners: progress.length,
          forgotBy: progress.filter((row) => row.lapseCount > 0).length,
        };
      }),
    );
  },
});

export const listAlgorithms = query({
  args: { caseId: v.id("algorithmCases") },
  handler: async (ctx, { caseId }) => {
    const [algorithms, progress] = await Promise.all([
      caseAlgorithms(ctx, caseId),
      caseProgress(ctx, caseId),
    ]);
    return algorithms
      .map((algorithm) => ({
        ...algorithm,
        usedBy: progress.filter((row) => row.preferredAlgId === algorithm._id).length,
      }))
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || b.popularity - a.popularity);
  },
});

export const createSet = mutation({
  args: {
    name: v.string(),
    slug: v.string(),
    category: v.string(),
    description: v.string(),
    difficulty: difficultyValidator,
    puzzleType: v.optional(v.string()),
    iconUrl: v.optional(v.string()),
    order: v.number(),
    isPublished: v.boolean(),
  },
  handler: async (ctx, args) =>
    await ctx.db.insert("algorithmSets", { ...args, caseCount: 0, createdAt: Date.now() }),
});

export const updateSet = mutation({
  args: {
    setId: v.id("algorithmSets"),
    name: v.optional(v.string()),
    slug: v.optional(v.string()),
    category: v.optional(v.string()),
    description: v.optional(v.string()),
    difficulty: v.optional(difficultyValidator),
    puzzleType: v.optional(v.string()),
    iconUrl: v.optional(v.string()),
    order: v.optional(v.number()),
    isPublished: v.optional(v.boolean()),
  },
  handler: async (ctx, { setId, ...updates }) => {
    await ctx.db.patch(setId, updates);
  },
});

/** Removes a case with its algorithms and everyone's progress on it. */
async function removeCase(ctx: MutationCtx, caseId: Id<"algorithmCases">) {
  for (const algorithm of await caseAlgorithms(ctx, caseId)) await ctx.db.delete(algorithm._id);
  for (const row of await caseProgress(ctx, caseId)) await ctx.db.delete(row._id);
  await ctx.db.delete(caseId);
}

export const deleteSet = mutation({
  args: { setId: v.id("algorithmSets") },
  handler: async (ctx, { setId }) => {
    const cases = await ctx.db
      .query("algorithmCases")
      .withIndex("by_set", (q) => q.eq("setId", setId))
      .collect();
    for (const item of cases) await removeCase(ctx, item._id);
    await ctx.db.delete(setId);
  },
});

/** Adds a case at the end of its set, together with its recommended algorithm. */
export const createCase = mutation({
  args: {
    setId: v.id("algorithmSets"),
    caseName: v.string(),
    slug: v.string(),
    notation: v.string(),
    moveCount: v.optional(v.number()),
    recognition: v.array(v.string()),
    difficulty: v.number(),
    frequency: v.number(),
    group: v.optional(v.string()),
    isStarter: v.optional(v.boolean()),
  },
  handler: async (ctx, { notation, moveCount, ...fields }) => {
    const moves = notation.trim();
    if (!moves || !fields.caseName.trim()) throw new Error("A case needs a name and an algorithm");
    const clash = await ctx.db
      .query("algorithmCases")
      .withIndex("by_set_slug", (q) => q.eq("setId", fields.setId).eq("slug", fields.slug))
      .first();
    if (clash) throw new Error("Another case in this set uses that slug");

    const last = await ctx.db
      .query("algorithmCases")
      .withIndex("by_set_order", (q) => q.eq("setId", fields.setId))
      .order("desc")
      .first();
    const now = Date.now();
    const caseId = await ctx.db.insert("algorithmCases", {
      ...fields,
      setupMoves: moves,
      order: (last?.order ?? 0) + 1,
      createdAt: now,
    });
    await ctx.db.insert("algorithms", {
      caseId,
      notation: moves,
      moveCount: moveCount ?? countMoves(moves),
      popularity: 50,
      isDefault: true,
      createdAt: now,
    });
    await recountSet(ctx, fields.setId);
    return caseId;
  },
});

export const updateCase = mutation({
  args: {
    caseId: v.id("algorithmCases"),
    caseName: v.string(),
    slug: v.string(),
    recognition: v.array(v.string()),
    difficulty: v.number(),
    frequency: v.number(),
    order: v.number(),
    // null returns the case to the catalogue default.
    group: v.union(v.string(), v.null()),
    isStarter: v.union(v.boolean(), v.null()),
  },
  handler: async (ctx, { caseId, group, isStarter, ...fields }) => {
    const item = await ctx.db.get(caseId);
    if (!item) throw new Error("Case not found");
    const clash = await ctx.db
      .query("algorithmCases")
      .withIndex("by_set_slug", (q) => q.eq("setId", item.setId).eq("slug", fields.slug))
      .first();
    if (clash && clash._id !== caseId) throw new Error("Another case in this set uses that slug");
    await ctx.db.patch(caseId, {
      ...fields,
      group: group ?? undefined,
      isStarter: isStarter ?? undefined,
    });
  },
});

export const deleteCase = mutation({
  args: { caseId: v.id("algorithmCases") },
  handler: async (ctx, { caseId }) => {
    const item = await ctx.db.get(caseId);
    if (!item) return;
    await removeCase(ctx, caseId);
    if (await ctx.db.get(item.setId)) await recountSet(ctx, item.setId);
  },
});

export const createAlgorithm = mutation({
  args: {
    caseId: v.id("algorithmCases"),
    notation: v.string(),
    moveCount: v.optional(v.number()),
    fingerTricks: v.optional(v.string()),
    isDefault: v.boolean(),
  },
  handler: async (ctx, args) => {
    const notation = args.notation.trim();
    if (!notation) throw new Error("Enter the moves");
    const algorithmId = await ctx.db.insert("algorithms", {
      caseId: args.caseId,
      notation,
      moveCount: args.moveCount ?? countMoves(notation),
      fingerTricks: args.fingerTricks,
      popularity: 50,
      isDefault: false,
      createdAt: Date.now(),
    });
    await syncRecommended(ctx, args.caseId, args.isDefault ? algorithmId : undefined);
    return algorithmId;
  },
});

export const updateAlgorithm = mutation({
  args: {
    algorithmId: v.id("algorithms"),
    notation: v.string(),
    moveCount: v.optional(v.number()),
    /** Empty clears it. */
    fingerTricks: v.string(),
    /** Can only turn on; recommend another algorithm to move it. */
    isDefault: v.boolean(),
  },
  handler: async (ctx, args) => {
    const algorithm = await ctx.db.get(args.algorithmId);
    if (!algorithm) throw new Error("Algorithm not found");
    const notation = args.notation.trim();
    if (!notation) throw new Error("Enter the moves");
    await ctx.db.patch(algorithm._id, {
      notation,
      moveCount: args.moveCount ?? countMoves(notation),
      fingerTricks: args.fingerTricks.trim() || undefined,
    });
    await syncRecommended(ctx, algorithm.caseId, args.isDefault ? algorithm._id : undefined);
  },
});

/** Deletes an algorithm and moves its users to the recommended one. */
export const deleteAlgorithm = mutation({
  args: { algorithmId: v.id("algorithms") },
  handler: async (ctx, { algorithmId }) => {
    const algorithm = await ctx.db.get(algorithmId);
    if (!algorithm) return;
    if ((await caseAlgorithms(ctx, algorithm.caseId)).length === 1) {
      throw new Error("A case needs at least one algorithm. Edit this one or delete the case.");
    }
    await ctx.db.delete(algorithmId);
    await syncRecommended(ctx, algorithm.caseId);
    const recommended = (await caseAlgorithms(ctx, algorithm.caseId)).find((a) => a.isDefault);
    for (const row of await caseProgress(ctx, algorithm.caseId)) {
      if (row.preferredAlgId === algorithmId) {
        await ctx.db.patch(row._id, { preferredAlgId: recommended?._id });
      }
    }
  },
});

/**
 * The whole catalogue, for backups and the health check. Cases and algorithms
 * refer to their parents by slug, so a file works on another deployment; ids
 * are only for linking back to this one.
 */
export const getCatalog = query({
  args: {},
  handler: async (ctx) => {
    const [sets, cases, algorithms] = await Promise.all([
      ctx.db.query("algorithmSets").collect(),
      ctx.db.query("algorithmCases").collect(),
      ctx.db.query("algorithms").collect(),
    ]);
    const setById = new Map(sets.map((set) => [set._id, set]));
    const caseById = new Map(cases.map((item) => [item._id, item]));
    return {
      sets: sets
        .sort((a, b) => a.order - b.order)
        .map((set) => ({
          id: set._id,
          name: set.name,
          slug: setSlug(set),
          category: set.category,
          description: set.description,
          difficulty: set.difficulty,
          puzzleType: set.puzzleType,
          order: set.order,
          isPublished: set.isPublished,
          caseCount: set.caseCount,
        })),
      cases: cases.flatMap((item) => {
        const set = setById.get(item.setId);
        return set
          ? [
              {
                id: item._id,
                setSlug: setSlug(set),
                caseName: item.caseName,
                slug: caseSlug(item),
                setupMoves: item.setupMoves,
                recognition: item.recognition,
                difficulty: item.difficulty,
                frequency: item.frequency,
                probability: item.probability,
                order: item.order,
                group: item.group,
                isStarter: item.isStarter,
              },
            ]
          : [];
      }),
      algorithms: algorithms.flatMap((algorithm) => {
        const item = caseById.get(algorithm.caseId);
        const set = item ? setById.get(item.setId) : undefined;
        return item && set
          ? [
              {
                setSlug: setSlug(set),
                caseSlug: caseSlug(item),
                notation: algorithm.notation,
                moveCount: algorithm.moveCount,
                fingerTricks: algorithm.fingerTricks,
                notes: algorithm.notes,
                videoUrl: algorithm.videoUrl,
                popularity: algorithm.popularity,
                isDefault: algorithm.isDefault,
              },
            ]
          : [];
      }),
    };
  },
});

const importSetValidator = v.object({
  name: v.string(),
  slug: v.optional(v.string()),
  category: v.string(),
  description: v.optional(v.string()),
  difficulty: v.optional(difficultyValidator),
  puzzleType: v.optional(v.string()),
  order: v.optional(v.number()),
  isPublished: v.optional(v.boolean()),
});

const importCaseValidator = v.object({
  setSlug: v.optional(v.string()),
  setName: v.optional(v.string()),
  caseName: v.string(),
  slug: v.optional(v.string()),
  setupMoves: v.string(),
  recognition: v.optional(v.array(v.string())),
  difficulty: v.optional(v.number()),
  frequency: v.optional(v.number()),
  probability: v.optional(v.number()),
  order: v.optional(v.number()),
  group: v.optional(v.string()),
  isStarter: v.optional(v.boolean()),
});

const importAlgorithmValidator = v.object({
  setSlug: v.optional(v.string()),
  setName: v.optional(v.string()),
  caseSlug: v.optional(v.string()),
  caseName: v.optional(v.string()),
  notation: v.string(),
  moveCount: v.optional(v.number()),
  fingerTricks: v.optional(v.string()),
  notes: v.optional(v.string()),
  videoUrl: v.optional(v.string()),
  popularity: v.optional(v.number()),
  isDefault: v.optional(v.boolean()),
});

async function findSet(ctx: QueryCtx, slug: string | undefined, name: string | undefined) {
  const bySlug = slug
    ? await ctx.db
        .query("algorithmSets")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .first()
    : null;
  if (bySlug || !name) return bySlug;
  // Only a handful of sets exist, so reading them is fine.
  const wanted = name.trim().toLowerCase();
  const sets = await ctx.db.query("algorithmSets").collect();
  return sets.find((set) => set.name.trim().toLowerCase() === wanted) ?? null;
}

async function findCase(
  ctx: QueryCtx,
  setId: Id<"algorithmSets">,
  slug: string | undefined,
  name: string | undefined,
) {
  const bySlug = slug
    ? await ctx.db
        .query("algorithmCases")
        .withIndex("by_set_slug", (q) => q.eq("setId", setId).eq("slug", slug))
        .first()
    : null;
  if (bySlug || !name) return bySlug;
  // Indexed: a scan of a large set (ZBLL has hundreds of cases) per lookup exceeds the read limit.
  return await ctx.db
    .query("algorithmCases")
    .withIndex("by_set_name", (q) => q.eq("setId", setId).eq("caseName", name))
    .first();
}

/**
 * Adds or updates part of a catalogue file. The client sends sets first, then
 * cases, then algorithms, in batches small enough for one transaction. Items
 * are matched by slug, then name, so importing a file twice changes nothing.
 */
export const importCatalogBatch = mutation({
  args: {
    sets: v.array(importSetValidator),
    cases: v.array(importCaseValidator),
    algorithms: v.array(importAlgorithmValidator),
  },
  handler: async (ctx, { sets, cases, algorithms }) => {
    if (sets.length + cases.length + algorithms.length > MAX_IMPORT_BATCH) {
      throw new Error(`Send at most ${MAX_IMPORT_BATCH} items at once`);
    }
    const now = Date.now();
    const result = {
      sets: { created: 0, updated: 0 },
      cases: { created: 0, updated: 0 },
      algorithms: { created: 0, updated: 0 },
      errors: [] as string[],
    };

    for (const data of sets) {
      const slug = data.slug ?? slugify(data.name);
      const existing = await findSet(ctx, slug, data.name);
      if (existing) {
        await ctx.db.patch(existing._id, { ...data, slug });
        result.sets.updated++;
      } else {
        await ctx.db.insert("algorithmSets", {
          name: data.name,
          slug,
          category: data.category,
          description: data.description ?? "",
          difficulty: data.difficulty ?? "intermediate",
          puzzleType: data.puzzleType ?? "3x3x3",
          order: data.order ?? 0,
          // A new set stays hidden until an admin has looked at it.
          isPublished: data.isPublished ?? false,
          caseCount: 0,
          createdAt: now,
        });
        result.sets.created++;
      }
    }

    const touchedSets = new Set<Id<"algorithmSets">>();
    for (const { setSlug: parentSlug, setName, setupMoves, ...data } of cases) {
      const set = await findSet(ctx, parentSlug, setName);
      if (!set) {
        result.errors.push(`Case "${data.caseName}": its set wasn't found`);
        continue;
      }
      if (data.probability !== undefined && !(data.probability > 0 && data.probability <= 1)) {
        result.errors.push(`Case "${data.caseName}": probability must be between 0 and 1`);
        continue;
      }
      const slug = data.slug ?? slugify(data.caseName);
      const existing = await findCase(ctx, set._id, slug, data.caseName);
      if (existing) {
        // Moves belong to the recommended algorithm, which arrives separately.
        await ctx.db.patch(existing._id, { ...data, slug });
        result.cases.updated++;
        continue;
      }
      const last = await ctx.db
        .query("algorithmCases")
        .withIndex("by_set_order", (q) => q.eq("setId", set._id))
        .order("desc")
        .first();
      await ctx.db.insert("algorithmCases", {
        ...data,
        setId: set._id,
        slug,
        setupMoves,
        recognition: data.recognition ?? [],
        difficulty: data.difficulty ?? 5,
        frequency: data.frequency ?? 3,
        order: data.order ?? (last?.order ?? 0) + 1,
        createdAt: now,
      });
      touchedSets.add(set._id);
      result.cases.created++;
    }
    for (const setId of touchedSets) await recountSet(ctx, setId);

    for (const data of algorithms) {
      const label = data.notation.length > 30 ? `${data.notation.slice(0, 30)}…` : data.notation;
      const set = await findSet(ctx, data.setSlug, data.setName);
      const item = set ? await findCase(ctx, set._id, data.caseSlug, data.caseName) : null;
      if (!item) {
        result.errors.push(`Algorithm "${label}": its case wasn't found`);
        continue;
      }
      const fields = {
        moveCount: data.moveCount ?? countMoves(data.notation),
        fingerTricks: data.fingerTricks,
        notes: data.notes,
        videoUrl: data.videoUrl,
      };
      const existing = (await caseAlgorithms(ctx, item._id)).find(
        (algorithm) => algorithm.notation === data.notation,
      );
      let algorithmId = existing?._id;
      if (existing) {
        await ctx.db.patch(existing._id, {
          moveCount: fields.moveCount,
          fingerTricks: fields.fingerTricks ?? existing.fingerTricks,
          notes: fields.notes ?? existing.notes,
          videoUrl: fields.videoUrl ?? existing.videoUrl,
          popularity: data.popularity ?? existing.popularity,
        });
        result.algorithms.updated++;
      } else {
        algorithmId = await ctx.db.insert("algorithms", {
          caseId: item._id,
          notation: data.notation,
          ...fields,
          popularity: data.popularity ?? 50,
          isDefault: false,
          createdAt: now,
        });
        result.algorithms.created++;
      }
      await syncRecommended(ctx, item._id, data.isDefault ? algorithmId : undefined);
    }
    return result;
  },
});

/** The parts of a catalogue file that say what each set should contain. */
const replaceArgs = {
  cases: v.array(
    v.object({
      setSlug: v.optional(v.string()),
      setName: v.optional(v.string()),
      caseName: v.string(),
      slug: v.optional(v.string()),
    }),
  ),
  algorithms: v.array(
    v.object({
      setSlug: v.optional(v.string()),
      setName: v.optional(v.string()),
      caseSlug: v.optional(v.string()),
      caseName: v.optional(v.string()),
      notation: v.string(),
    }),
  ),
};

type ReplaceFile = {
  cases: Array<{ setSlug?: string; setName?: string; caseName: string; slug?: string }>;
  algorithms: Array<{
    setSlug?: string;
    setName?: string;
    caseSlug?: string;
    caseName?: string;
    notation: string;
  }>;
};

/**
 * What replacing sets with a file would remove: in every set the file lists
 * cases for, the cases it doesn't list, and the algorithms of listed cases
 * that it doesn't list. Matching follows the import: slug, then name.
 */
async function planReplace(ctx: QueryCtx, file: ReplaceFile) {
  const setCache = new Map<string, Doc<"algorithmSets"> | null>();
  const resolveSet = async (slug?: string, name?: string) => {
    const key = `${slug ?? ""}|${name ?? ""}`;
    if (!setCache.has(key)) setCache.set(key, await findSet(ctx, slug, name));
    return setCache.get(key) ?? null;
  };

  const listed = new Map<Id<"algorithmSets">, { slugs: Set<string>; names: Set<string> }>();
  for (const item of file.cases) {
    const set = await resolveSet(item.setSlug, item.setName);
    if (!set) continue;
    const entry = listed.get(set._id) ?? { slugs: new Set(), names: new Set() };
    entry.slugs.add(item.slug ?? slugify(item.caseName));
    entry.names.add(item.caseName);
    listed.set(set._id, entry);
  }
  const fileAlgorithms = new Map<Id<"algorithmSets">, ReplaceFile["algorithms"]>();
  for (const algorithm of file.algorithms) {
    const set = await resolveSet(algorithm.setSlug, algorithm.setName);
    if (!set || !listed.has(set._id)) continue;
    fileAlgorithms.set(set._id, [...(fileAlgorithms.get(set._id) ?? []), algorithm]);
  }

  const cases: Array<{ caseId: Id<"algorithmCases">; setName: string; caseName: string; learners: number }> = [];
  const algorithms: Array<{
    algorithmId: Id<"algorithms">;
    caseId: Id<"algorithmCases">;
    setName: string;
    caseName: string;
    notation: string;
    learners: number;
  }> = [];
  const sets: Array<{ setId: Id<"algorithmSets">; name: string }> = [];

  for (const [setId, keep] of listed) {
    const set = await ctx.db.get(setId);
    if (!set) continue;
    sets.push({ setId, name: set.name });
    const items = await ctx.db
      .query("algorithmCases")
      .withIndex("by_set", (q) => q.eq("setId", setId))
      .collect();
    for (const item of items) {
      const slug = caseSlug(item);
      const progress = await caseProgress(ctx, item._id);
      if (!keep.slugs.has(slug) && !keep.names.has(item.caseName)) {
        cases.push({
          caseId: item._id,
          setName: set.name,
          caseName: item.caseName,
          learners: countLearners(progress),
        });
        continue;
      }
      const notations = new Set(
        (fileAlgorithms.get(setId) ?? [])
          .filter((a) => a.caseSlug === slug || a.caseName === item.caseName)
          .map((a) => a.notation),
      );
      for (const algorithm of await caseAlgorithms(ctx, item._id)) {
        if (notations.has(algorithm.notation)) continue;
        algorithms.push({
          algorithmId: algorithm._id,
          caseId: item._id,
          setName: set.name,
          caseName: item.caseName,
          notation: algorithm.notation,
          learners: countLearners(progress.filter((row) => row.preferredAlgId === algorithm._id)),
        });
      }
    }
  }
  return { sets, cases, algorithms };
}

/** Preview for "Replace": what applying the file would remove, and who is affected. */
export const previewReplace = query({
  args: replaceArgs,
  handler: async (ctx, file) => {
    const plan = await planReplace(ctx, file);
    return {
      sets: plan.sets.map((s) => s.name),
      cases: plan.cases.map(({ caseId, ...rest }) => ({ id: caseId, ...rest })),
      algorithms: plan.algorithms.map(({ algorithmId, caseId: _caseId, ...rest }) => ({
        id: algorithmId,
        ...rest,
      })),
    };
  },
});

/**
 * Removes what `previewReplace` lists. Run it after importing the file, so
 * the file's own algorithms exist. A case is never left without an algorithm.
 * Learners on a removed algorithm move to the case's recommended one; those
 * on a removed case lose it, as with deleting a case.
 */
export const applyReplace = mutation({
  args: replaceArgs,
  handler: async (ctx, file) => {
    const plan = await planReplace(ctx, file);
    const result = { casesRemoved: 0, algorithmsRemoved: 0, skipped: [] as string[] };

    const byCase = new Map<Id<"algorithmCases">, typeof plan.algorithms>();
    for (const algorithm of plan.algorithms) {
      byCase.set(algorithm.caseId, [...(byCase.get(algorithm.caseId) ?? []), algorithm]);
    }
    for (const [caseId, removals] of byCase) {
      const all = await caseAlgorithms(ctx, caseId);
      if (all.length <= removals.length) {
        result.skipped.push(
          `${removals[0].setName} ${removals[0].caseName}: kept its algorithms, because the file's aren't imported`,
        );
        continue;
      }
      for (const { algorithmId } of removals) await ctx.db.delete(algorithmId);
      await syncRecommended(ctx, caseId);
      const recommended = (await caseAlgorithms(ctx, caseId)).find((a) => a.isDefault);
      const removed = new Set<Id<"algorithms">>(removals.map((r) => r.algorithmId));
      for (const row of await caseProgress(ctx, caseId)) {
        if (row.preferredAlgId && removed.has(row.preferredAlgId)) {
          await ctx.db.patch(row._id, { preferredAlgId: recommended?._id });
        }
      }
      result.algorithmsRemoved += removals.length;
    }

    for (const { caseId } of plan.cases) {
      await removeCase(ctx, caseId);
      result.casesRemoved++;
    }
    for (const { setId } of plan.sets) await recountSet(ctx, setId);
    return result;
  },
});

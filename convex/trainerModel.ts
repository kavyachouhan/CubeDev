import type { Infer } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { caseGroup, caseHref, isStarterCase, slugify, STARTER_SET_SLUGS } from "../lib/algorithms/catalog";
import { isValidDay, type TrainerDay } from "../lib/algorithms/day";
import { compareNew, DEFAULT_LIMITS } from "../lib/algorithms/queue";
import { measureRecallSpeeds, type RecallSpeed } from "../lib/algorithms/recall-speed";
import { fromLegacy, isDue, type MemoryState } from "../lib/algorithms/srs";
import type {
  algorithmRefValidator,
  focusValidator,
  progressSnapshotValidator,
} from "./trainerValidators";

type Ctx = QueryCtx | MutationCtx;
type Progress = Doc<"userAlgorithmProgress">;

export type AlgorithmRef = Infer<typeof algorithmRefValidator>;
export type ProgressSnapshot = Infer<typeof progressSnapshotValidator>;
export type Focus = Infer<typeof focusValidator>;

/** Throws on a malformed day, so nothing is ever scheduled against a bad one. */
export function requireValidDay(day: TrainerDay) {
  if (!isValidDay(day)) throw new Error("Invalid date");
}

export function refKey(ref: AlgorithmRef): string {
  return ref.kind === "case" ? `case:${ref.caseId}` : `custom:${ref.algorithmId}`;
}

export function progressRef(row: Progress): AlgorithmRef | null {
  if (row.caseId) return { kind: "case", caseId: row.caseId };
  if (row.customSetId && row.customAlgorithmId) {
    return {
      kind: "custom",
      customSetId: row.customSetId,
      algorithmId: row.customAlgorithmId,
    };
  }
  return null;
}

/** Scheduling state of a row, converting rows written before the FSRS engine. */
export function toState(row: Progress): MemoryState {
  const legacy = fromLegacy(row);
  return {
    stage: row.learningStage,
    stability: row.stability ?? legacy.stability,
    difficulty: row.difficulty ?? legacy.difficulty,
    learningStep: row.learningStep ?? legacy.learningStep,
    consecutiveCorrect: row.consecutiveCorrect ?? legacy.consecutiveCorrect,
    recentRatings: row.recentRatings ?? [],
    interval: row.interval,
    dueAt: row.nextReviewDate,
    lastReviewedAt: row.lastReviewedAt,
    reviewCount: row.reviewCount,
    lapseCount: row.lapseCount,
    masteredAt: row.masteredAt,
  };
}

/** The columns that store a scheduling state. */
export function stateColumns(state: MemoryState) {
  return {
    learningStage: state.stage,
    stability: state.stability,
    difficulty: state.difficulty,
    learningStep: state.learningStep,
    consecutiveCorrect: state.consecutiveCorrect,
    recentRatings: state.recentRatings,
    interval: state.interval,
    nextReviewDate: state.dueAt,
    lastReviewedAt: state.lastReviewedAt,
    reviewCount: state.reviewCount,
    lapseCount: state.lapseCount,
    masteredAt: state.masteredAt,
  };
}

export function takeSnapshot(row: Progress): ProgressSnapshot {
  return {
    ...stateColumns(toState(row)),
    accuracyRate: row.accuracyRate,
    recognitionTimes: row.recognitionTimes,
    recallTimes: row.recallTimes,
  };
}

/** Patch that restores a snapshot; listing optional columns clears those that were unset. */
export function restoreSnapshot(snapshot: ProgressSnapshot) {
  return { ...snapshot, masteredAt: snapshot.masteredAt, recallTimes: snapshot.recallTimes };
}

export function canUndoKnown(row: Progress): boolean {
  return row.known !== undefined && row.known.reviewCount === row.reviewCount;
}

export async function findProgress(
  ctx: Ctx,
  userId: Id<"users">,
  ref: AlgorithmRef,
): Promise<Progress | null> {
  if (ref.kind === "case") {
    return await ctx.db
      .query("userAlgorithmProgress")
      .withIndex("by_user_case", (q) => q.eq("userId", userId).eq("caseId", ref.caseId))
      .first();
  }
  return await ctx.db
    .query("userAlgorithmProgress")
    .withIndex("by_user_custom", (q) =>
      q.eq("userId", userId).eq("customAlgorithmId", ref.algorithmId),
    )
    .first();
}

export interface TrackedAlgorithm {
  key: string;
  ref: AlgorithmRef;
  row: Progress;
  state: MemoryState;
  setId: Id<"algorithmSets"> | null;
  /** Null until enough recalls have been timed. */
  speed: RecallSpeed | null;
}

/** Everything the user has started. One indexed read, whatever the catalogue size. */
export async function loadTracked(ctx: Ctx, userId: Id<"users">): Promise<TrackedAlgorithm[]> {
  const rows = await ctx.db
    .query("userAlgorithmProgress")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();

  const tracked: TrackedAlgorithm[] = [];
  for (const row of rows) {
    const ref = progressRef(row);
    if (!ref || row.learningStage === "new") continue;
    // Only rows that predate the setId column need the extra read.
    const setId =
      row.setId ?? (row.caseId ? ((await ctx.db.get(row.caseId))?.setId ?? null) : null);
    tracked.push({ key: refKey(ref), ref, row, state: toState(row), setId, speed: null });
  }

  // Each algorithm is compared with the rest of its set.
  const speeds = measureRecallSpeeds(
    tracked.map((t) => ({
      group: t.setId ?? (t.ref.kind === "custom" ? t.ref.customSetId : "none"),
      times: t.row.recallTimes ?? [],
    })),
  );
  return tracked.map((t, i) => ({ ...t, speed: speeds[i] }));
}

export async function loadSettings(ctx: Ctx, userId: Id<"users">) {
  const row = await ctx.db
    .query("algorithmTrainerSettings")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .first();
  return {
    newPerDay: row?.newPerDay ?? DEFAULT_LIMITS.newPerDay,
    reviewsPerDay: row?.reviewsPerDay ?? DEFAULT_LIMITS.reviewsPerDay,
    focus: row?.focus ?? null,
  };
}

export async function getDailyStats(ctx: Ctx, userId: Id<"users">, dayKey: string) {
  return await ctx.db
    .query("algorithmDailyStats")
    .withIndex("by_user_day", (q) => q.eq("userId", userId).eq("dayKey", dayKey))
    .first();
}

type DailyCounters = Omit<
  Doc<"algorithmDailyStats">,
  "_id" | "_creationTime" | "userId" | "dayKey"
>;

/** Adds to a day's totals. Pass negative numbers to take an answer back. */
export async function bumpDailyStats(
  ctx: MutationCtx,
  userId: Id<"users">,
  dayKey: string,
  delta: Partial<DailyCounters>,
) {
  const row = await getDailyStats(ctx, userId, dayKey);
  const next = (name: keyof DailyCounters) =>
    Math.max(0, (row?.[name] ?? 0) + (delta[name] ?? 0));
  const counters: DailyCounters = {
    reviews: next("reviews"),
    correct: next("correct"),
    spacedReviews: next("spacedReviews"),
    spacedCorrect: next("spacedCorrect"),
    limitedReviews: next("limitedReviews"),
    newLearned: next("newLearned"),
  };
  if (row) await ctx.db.patch(row._id, counters);
  else await ctx.db.insert("algorithmDailyStats", { userId, dayKey, ...counters });
}

/** The user's algorithm for a case: their choice, else the recommended one, else any. */
export async function resolveAlgorithm(
  ctx: Ctx,
  caseId: Id<"algorithmCases">,
  preferredId?: Id<"algorithms">,
): Promise<Doc<"algorithms"> | null> {
  const preferred = preferredId ? await ctx.db.get(preferredId) : null;
  if (preferred?.caseId === caseId) return preferred;
  return (
    (await ctx.db
      .query("algorithms")
      .withIndex("by_case_default", (q) => q.eq("caseId", caseId).eq("isDefault", true))
      .first()) ??
    (await ctx.db
      .query("algorithms")
      .withIndex("by_case", (q) => q.eq("caseId", caseId))
      .first())
  );
}

export function setSlug(set: Pick<Doc<"algorithmSets">, "slug" | "name">): string {
  return set.slug ?? slugify(set.name);
}

export function caseSlug(item: Pick<Doc<"algorithmCases">, "slug" | "caseName">): string {
  return item.slug ?? slugify(item.caseName);
}

/** An algorithm with everything a card needs to show it. */
export interface AlgorithmDetails {
  key: string;
  ref: AlgorithmRef;
  name: string;
  setName: string;
  /** The library set's slug; null for the user's own algorithms. */
  setSlug: string | null;
  href: string;
  puzzle: string;
  /** The user's algorithm. Its inverse draws the case, at the angle they solve it from. */
  notation: string;
  hints: string[];
  notes: string | null;
}

/** Resolves display details, reading each set once. Null when the algorithm was removed. */
export function detailLoader(ctx: Ctx) {
  const sets = new Map<string, Doc<"algorithmSets"> | null>();
  const customSets = new Map<string, Doc<"customAlgorithmSets"> | null>();

  return async (
    ref: AlgorithmRef,
    preferredId?: Id<"algorithms">,
  ): Promise<AlgorithmDetails | null> => {
    if (ref.kind === "custom") {
      let set = customSets.get(ref.customSetId);
      if (set === undefined) {
        set = await ctx.db.get(ref.customSetId);
        customSets.set(ref.customSetId, set);
      }
      const custom = set?.customAlgorithms?.find((a) => a.id === ref.algorithmId);
      if (!set || !custom) return null;
      return {
        key: refKey(ref),
        ref,
        name: custom.name,
        setName: set.name,
        setSlug: null,
        href: `/cube-lab/algorithm-trainer/custom/${set._id}`,
        puzzle: "3x3x3",
        notation: custom.notation,
        hints: [],
        notes: custom.notes ?? null,
      };
    }

    const item = await ctx.db.get(ref.caseId);
    if (!item) return null;
    let set = sets.get(item.setId);
    if (set === undefined) {
      set = await ctx.db.get(item.setId);
      sets.set(item.setId, set);
    }
    if (!set) return null;
    const algorithm = await resolveAlgorithm(ctx, item._id, preferredId);
    return {
      key: refKey(ref),
      ref,
      name: item.caseName,
      setName: set.name,
      setSlug: setSlug(set),
      href: caseHref(caseSlug(item), setSlug(set)),
      puzzle: set.puzzleType ?? "3x3x3",
      notation: algorithm?.notation ?? item.setupMoves,
      hints: item.recognition,
      notes: algorithm?.fingerTricks ?? algorithm?.notes ?? null,
    };
  };
}

export function customSetRefs(set: Doc<"customAlgorithmSets">): AlgorithmRef[] {
  return [
    ...set.caseIds.map((caseId) => ({ kind: "case" as const, caseId })),
    ...(set.customAlgorithms ?? []).map((a) => ({
      kind: "custom" as const,
      customSetId: set._id,
      algorithmId: a.id,
    })),
  ];
}

/** A custom set's algorithms that still exist; admins can remove catalogue cases. */
export async function existingCustomSetRefs(
  ctx: Ctx,
  set: Doc<"customAlgorithmSets">,
): Promise<AlgorithmRef[]> {
  const found = await Promise.all(
    customSetRefs(set).map(async (ref) =>
      ref.kind === "custom" || (await ctx.db.get(ref.caseId)) ? ref : null,
    ),
  );
  return found.filter((ref) => ref !== null);
}

export interface SetCounts {
  total: number;
  started: number;
  mastered: number;
  due: number;
}

export function countStates(total: number, states: MemoryState[], day: TrainerDay): SetCounts {
  return {
    total,
    started: states.length,
    mastered: states.filter((s) => s.stage === "mastered").length,
    due: states.filter((s) => isDue(s, day)).length,
  };
}

export async function loadPublishedSets(ctx: Ctx) {
  const sets = await ctx.db
    .query("algorithmSets")
    .withIndex("by_published", (q) => q.eq("isPublished", true))
    .collect();
  return sets.sort((a, b) => a.order - b.order);
}

/**
 * Beginner case ids by set. Reads only the small sets with default starters,
 * plus the cases an admin has marked explicitly.
 */
export async function loadStarterCases(ctx: Ctx, sets: Doc<"algorithmSets">[]) {
  const starters = new Map<Id<"algorithmSets">, Set<Id<"algorithmCases">>>();
  const add = (item: Doc<"algorithmCases">) => {
    const ids = starters.get(item.setId) ?? new Set();
    ids.add(item._id);
    starters.set(item.setId, ids);
  };
  for (const set of sets) {
    const slug = setSlug(set);
    if (!STARTER_SET_SLUGS.includes(slug)) continue;
    const cases = await ctx.db
      .query("algorithmCases")
      .withIndex("by_set", (q) => q.eq("setId", set._id))
      .collect();
    cases.filter((c) => isStarterCase(slug, c)).forEach(add);
  }
  const marked = await ctx.db
    .query("algorithmCases")
    .withIndex("by_starter", (q) => q.eq("isStarter", true))
    .collect();
  marked.forEach(add);
  return starters;
}

export interface ResolvedFocus {
  focus: Focus;
  name: string;
  href: string;
  counts: SetCounts;
  /** Not started yet, in the order they should be learned. */
  remaining: AlgorithmRef[];
}

/**
 * What Learn New draws from: the user's choice, else the unfinished set they
 * started most recently, else the starter PLL cases.
 */
export async function resolveFocus(
  ctx: Ctx,
  userId: Id<"users">,
  chosen: Focus | null,
  tracked: TrackedAlgorithm[],
  day: TrainerDay,
): Promise<ResolvedFocus | null> {
  const byKey = new Map(tracked.map((t) => [t.key, t]));
  const describe = (refs: AlgorithmRef[]) => ({
    counts: countStates(
      refs.length,
      refs.flatMap((ref) => byKey.get(refKey(ref))?.state ?? []),
      day,
    ),
    remaining: refs.filter((ref) => !byKey.has(refKey(ref))),
  });

  if (chosen?.kind === "custom") {
    const set = await ctx.db.get(chosen.customSetId);
    if (set && set.userId === userId) {
      return {
        focus: chosen,
        name: set.name,
        href: `/cube-lab/algorithm-trainer/custom/${set._id}`,
        ...describe(await existingCustomSetRefs(ctx, set)),
      };
    }
  }

  let set = chosen?.kind === "set" ? await ctx.db.get(chosen.setId) : null;
  let starterOnly = chosen?.kind === "set" && chosen.starterOnly;
  if (!set?.isPublished) {
    const sets = await loadPublishedSets(ctx);
    const started = new Map<string, { count: number; latest: number }>();
    for (const { setId, row } of tracked) {
      if (!setId) continue;
      const entry = started.get(setId) ?? { count: 0, latest: 0 };
      started.set(setId, {
        count: entry.count + 1,
        latest: Math.max(entry.latest, row.firstLearnedAt),
      });
    }
    const unfinished = sets.filter((s) => (started.get(s._id)?.count ?? 0) < s.caseCount);
    const recent = unfinished
      .filter((s) => started.has(s._id))
      .sort(
        (a, b) => (started.get(b._id)?.latest ?? 0) - (started.get(a._id)?.latest ?? 0),
      )[0];
    set = recent ?? unfinished.find((s) => setSlug(s) === "pll") ?? unfinished[0] ?? null;
    starterOnly = set !== null && !recent && setSlug(set) === "pll";
  }
  if (!set) return null;

  const slug = setSlug(set);
  const cases = (
    await ctx.db
      .query("algorithmCases")
      .withIndex("by_set_order", (q) => q.eq("setId", set._id))
      .collect()
  )
    .map((item) => ({ ...item, isStarter: isStarterCase(slug, item) }))
    .filter((item) => !starterOnly || item.isStarter)
    .sort(compareNew);
  return {
    focus: { kind: "set", setId: set._id, starterOnly },
    name: starterOnly ? `${set.name} starter cases` : set.name,
    href: `/cube-lab/algorithm-trainer/sets/${slug}`,
    ...describe(cases.map((c) => ({ kind: "case" as const, caseId: c._id }))),
  };
}

export function describeCase(slug: string, item: Doc<"algorithmCases">) {
  return {
    _id: item._id,
    name: item.caseName,
    slug: caseSlug(item),
    group: caseGroup(slug, item),
    isStarter: isStarterCase(slug, item),
    difficulty: item.difficulty,
    frequency: item.frequency,
    probability: item.probability ?? null,
  };
}

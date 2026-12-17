import { v } from "convex/values";
import { mutation, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireUser } from "./auth";
import {
  algorithmRefValidator,
  dayValidator,
  focusValidator,
  practiceModeValidator,
  ratingValidator,
} from "./trainerValidators";
import {
  bumpDailyStats,
  canUndoKnown,
  findProgress,
  refKey,
  requireValidDay,
  resolveAlgorithm,
  restoreSnapshot,
  stateColumns,
  takeSnapshot,
  toState,
  type AlgorithmRef,
} from "./trainerModel";
import { isCurrentDay, type TrainerDay } from "../lib/algorithms/day";
import { DEFAULT_LIMITS, LIMIT_BOUNDS } from "../lib/algorithms/queue";
import { addRecallTime } from "../lib/algorithms/recall-speed";
import {
  applyReview,
  isCorrect,
  knownCheckDays,
  markKnownState,
  startLearningState,
  type MemoryState,
} from "../lib/algorithms/srs";

/** Longer than this and the user had walked away, so the time means nothing. */
const MAX_RECALL_MS = 2 * 60 * 1000;
const MAX_EXECUTION_MS = 5 * 60 * 1000;
const MAX_BULK = 600;

function requireToday(day: TrainerDay, now: number) {
  requireValidDay(day);
  if (!isCurrentDay(day, now)) {
    throw new Error("Your device's date looks wrong. Check it and reload the page.");
  }
}

/** The algorithm behind a ref, after checking the user may track it. */
async function requireAlgorithm(ctx: MutationCtx, userId: Id<"users">, ref: AlgorithmRef) {
  if (ref.kind === "custom") {
    const set = await ctx.db.get(ref.customSetId);
    if (!set || set.userId !== userId) throw new Error("Custom set not found");
    if (!set.customAlgorithms?.some((a) => a.id === ref.algorithmId)) {
      throw new Error("Algorithm not found");
    }
    return {
      difficulty: undefined,
      columns: { customSetId: set._id, customAlgorithmId: ref.algorithmId },
    };
  }
  const item = await ctx.db.get(ref.caseId);
  if (!item) throw new Error("Algorithm not found");
  return { difficulty: item.difficulty, columns: { caseId: item._id, setId: item.setId } };
}

async function insertProgress(
  ctx: MutationCtx,
  args: {
    userId: Id<"users">;
    ref: AlgorithmRef;
    state: MemoryState;
    columns: Awaited<ReturnType<typeof requireAlgorithm>>["columns"];
    now: number;
    preferredAlgId?: Id<"algorithms">;
    known?: Doc<"userAlgorithmProgress">["known"];
  },
) {
  const algorithm =
    args.ref.kind === "case"
      ? await resolveAlgorithm(ctx, args.ref.caseId, args.preferredAlgId)
      : null;
  return await ctx.db.insert("userAlgorithmProgress", {
    userId: args.userId,
    ...args.columns,
    preferredAlgId: algorithm?._id,
    ...stateColumns(args.state),
    known: args.known,
    recognitionTimes: [],
    executionTimes: [],
    accuracyRate: 0,
    firstLearnedAt: args.now,
    createdAt: args.now,
  });
}

/** New → Learning. Starting twice is harmless. */
export const startLearning = mutation({
  args: {
    ref: algorithmRefValidator,
    preferredAlgId: v.optional(v.id("algorithms")),
    day: dayValidator,
  },
  handler: async (ctx, { ref, preferredAlgId, day }) => {
    const user = await requireUser(ctx);
    const now = Date.now();
    requireToday(day, now);
    const { difficulty, columns } = await requireAlgorithm(ctx, user._id, ref);

    const existing = await findProgress(ctx, user._id, ref);
    if (existing && existing.learningStage !== "new") return existing._id;

    const state = startLearningState(now, difficulty);
    await bumpDailyStats(ctx, user._id, day.key, { newLearned: 1 });
    if (existing) {
      await ctx.db.patch(existing._id, { ...columns, ...stateColumns(state), firstLearnedAt: now });
      return existing._id;
    }
    return await insertProgress(ctx, { userId: user._id, ref, state, columns, now, preferredAlgId });
  },
});

function reviewCounters(
  sign: 1 | -1,
  review: { correct: boolean; spaced: boolean; stageBefore: string },
) {
  return {
    reviews: sign,
    correct: review.correct ? sign : 0,
    spacedReviews: review.spaced ? sign : 0,
    spacedCorrect: review.spaced && review.correct ? sign : 0,
    // The daily limit never holds back learning, so learning doesn't use it up.
    limitedReviews: review.spaced && review.stageBefore !== "learning" ? sign : 0,
  };
}

/**
 * Records one graded recall. A retry with the same `clientReviewId` changes
 * nothing, and neither does an answer from a tab that hasn't seen the latest
 * review.
 */
export const recordReview = mutation({
  args: {
    ref: algorithmRefValidator,
    rating: ratingValidator,
    mode: practiceModeValidator,
    recallMs: v.optional(v.number()),
    clientReviewId: v.string(),
    expectedReviewCount: v.number(),
    day: dayValidator,
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const now = Date.now();
    requireToday(args.day, now);
    if (args.clientReviewId.length < 8 || args.clientReviewId.length > 64) {
      throw new Error("Invalid review");
    }

    const duplicate = await ctx.db
      .query("algorithmReviews")
      .withIndex("by_user_client_id", (q) =>
        q.eq("userId", user._id).eq("clientReviewId", args.clientReviewId),
      )
      .first();
    if (duplicate) return { status: "duplicate" as const };

    const row = await findProgress(ctx, user._id, args.ref);
    if (!row || row.learningStage === "new" || row.reviewCount !== args.expectedReviewCount) {
      return { status: "stale" as const };
    }

    const result = applyReview(toState(row), args.rating, {
      now,
      day: args.day,
      seed: refKey(args.ref),
    });
    const recallMs =
      args.recallMs !== undefined && args.recallMs > 0 && args.recallMs <= MAX_RECALL_MS
        ? Math.round(args.recallMs)
        : undefined;
    const previouslyCorrect = (row.accuracyRate / 100) * row.reviewCount;
    // Recognition speed counts only real recalls: not misses, and not the
    // same-session steps right after an introduction, when the case was just seen.
    const recallTimes =
      recallMs !== undefined &&
      result.correct &&
      (result.spaced || row.learningStage !== "learning")
        ? addRecallTime(row.recallTimes, recallMs)
        : row.recallTimes;

    await ctx.db.patch(row._id, {
      ...stateColumns(result.state),
      accuracyRate:
        ((previouslyCorrect + (result.correct ? 1 : 0)) / result.state.reviewCount) * 100,
      recallTimes,
    });
    await ctx.db.insert("algorithmReviews", {
      userId: user._id,
      progressId: row._id,
      clientReviewId: args.clientReviewId,
      rating: args.rating,
      mode: args.mode,
      recallMs,
      scheduled: result.scheduled,
      spaced: result.spaced,
      stageAfter: result.state.stage,
      before: takeSnapshot(row),
      dayKey: args.day.key,
      reviewedAt: now,
    });
    await bumpDailyStats(
      ctx,
      user._id,
      args.day.key,
      reviewCounters(1, {
        correct: result.correct,
        spaced: result.spaced,
        stageBefore: row.learningStage,
      }),
    );
    return { status: "recorded" as const };
  },
});

/** Takes back the latest answer for an algorithm. */
export const undoReview = mutation({
  args: { clientReviewId: v.string() },
  handler: async (ctx, { clientReviewId }) => {
    const user = await requireUser(ctx);
    const review = await ctx.db
      .query("algorithmReviews")
      .withIndex("by_user_client_id", (q) =>
        q.eq("userId", user._id).eq("clientReviewId", clientReviewId),
      )
      .first();
    const row = review ? await ctx.db.get(review.progressId) : null;
    if (!review || !row || row.reviewCount !== review.before.reviewCount + 1) {
      throw new Error("This answer can no longer be undone");
    }
    await ctx.db.patch(row._id, restoreSnapshot(review.before));
    await ctx.db.delete(review._id);
    await bumpDailyStats(
      ctx,
      user._id,
      review.dayKey,
      reviewCounters(-1, {
        correct: isCorrect(review.rating),
        spaced: review.spaced,
        stageBefore: review.before.learningStage,
      }),
    );
  },
});

/** One timed repetition from a speed drill. Speed never moves the schedule. */
export const recordExecution = mutation({
  args: { ref: algorithmRefValidator, timeMs: v.number() },
  handler: async (ctx, { ref, timeMs }) => {
    const user = await requireUser(ctx);
    if (!(timeMs > 0 && timeMs <= MAX_EXECUTION_MS)) throw new Error("Invalid time");
    const row = await findProgress(ctx, user._id, ref);
    if (!row) throw new Error("Start learning this algorithm first");
    await ctx.db.patch(row._id, {
      executionTimes: [...row.executionTimes, Math.round(timeMs)].slice(-10),
    });
  },
});

export const recordSession = mutation({
  args: {
    mode: practiceModeValidator,
    casesReviewed: v.number(),
    averageRecallMs: v.optional(v.number()),
    accuracyRate: v.number(),
    durationMs: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (
      !Number.isInteger(args.casesReviewed) ||
      args.casesReviewed < 1 ||
      !(args.accuracyRate >= 0 && args.accuracyRate <= 100) ||
      !(args.durationMs >= 0)
    ) {
      throw new Error("Invalid session");
    }
    await ctx.db.insert("algorithmPracticeSessions", {
      userId: user._id,
      sessionType: "mixed",
      mode: args.mode,
      casesReviewed: args.casesReviewed,
      averageRecognitionTime: args.averageRecallMs,
      accuracyRate: args.accuracyRate,
      duration: args.durationMs,
      createdAt: Date.now(),
    });
  },
});

/**
 * New or Learning → Reviewing on the user's word. Algorithms already in review
 * are left alone. Returns what changed, so it can be undone in one call.
 */
export const markKnown = mutation({
  args: { refs: v.array(algorithmRefValidator), day: dayValidator },
  handler: async (ctx, { refs, day }) => {
    const user = await requireUser(ctx);
    const now = Date.now();
    requireToday(day, now);
    if (refs.length > MAX_BULK) throw new Error("Too many algorithms at once");

    const marked: AlgorithmRef[] = [];
    for (const ref of refs) {
      const row = await findProgress(ctx, user._id, ref);
      if (row?.learningStage === "reviewing" || row?.learningStage === "mastered") continue;
      const { difficulty, columns } = await requireAlgorithm(ctx, user._id, ref);
      const started = row && row.learningStage !== "new" ? row : null;
      const state = markKnownState(started ? toState(started) : null, {
        now,
        day,
        checkInDays: knownCheckDays(marked.length, refs.length),
        caseDifficulty: difficulty,
      });
      const known = {
        at: now,
        reviewCount: state.reviewCount,
        previous: started ? takeSnapshot(started) : undefined,
      };
      if (row) await ctx.db.patch(row._id, { ...stateColumns(state), known });
      else await insertProgress(ctx, { userId: user._id, ref, state, columns, now, known });
      marked.push(ref);
    }
    return { marked };
  },
});

/** Puts algorithms back exactly as they were before "Already Known". */
export const undoKnown = mutation({
  args: { refs: v.array(algorithmRefValidator) },
  handler: async (ctx, { refs }) => {
    const user = await requireUser(ctx);
    if (refs.length > MAX_BULK) throw new Error("Too many algorithms at once");
    let restored = 0;
    for (const ref of refs) {
      const row = await findProgress(ctx, user._id, ref);
      if (!row?.known || !canUndoKnown(row)) continue;
      if (row.known.previous) {
        await ctx.db.patch(row._id, { ...restoreSnapshot(row.known.previous), known: undefined });
      } else {
        await ctx.db.delete(row._id);
      }
      restored++;
    }
    return { restored };
  },
});

/** Any state → New. The review history stays, so streaks and totals don't change. */
export const resetProgress = mutation({
  args: { ref: algorithmRefValidator, day: dayValidator },
  handler: async (ctx, { ref, day }) => {
    const user = await requireUser(ctx);
    requireValidDay(day);
    const row = await findProgress(ctx, user._id, ref);
    if (!row) return;
    // Starting something by accident shouldn't use up today's allowance.
    if (!row.known && row.firstLearnedAt >= day.start && row.firstLearnedAt < day.end) {
      await bumpDailyStats(ctx, user._id, day.key, { newLearned: -1 });
    }
    await ctx.db.delete(row._id);
  },
});

/**
 * Switches the algorithm used for a case. The hands have to learn the new one,
 * so a case in long-term review comes back today to check it.
 */
export const changeAlgorithm = mutation({
  args: { caseId: v.id("algorithmCases"), algorithmId: v.id("algorithms") },
  handler: async (ctx, { caseId, algorithmId }) => {
    const user = await requireUser(ctx);
    const algorithm = await ctx.db.get(algorithmId);
    if (algorithm?.caseId !== caseId) throw new Error("Algorithm not found");
    const row = await findProgress(ctx, user._id, { kind: "case", caseId });
    if (!row) throw new Error("Start learning this algorithm first");
    if (row.preferredAlgId === algorithmId) return { reviewToday: false };
    const inReview = row.learningStage === "reviewing" || row.learningStage === "mastered";
    await ctx.db.patch(row._id, {
      preferredAlgId: algorithmId,
      ...(inReview && { nextReviewDate: Math.min(row.nextReviewDate, Date.now()) }),
    });
    return { reviewToday: inReview };
  },
});

async function saveSettings(
  ctx: MutationCtx,
  userId: Id<"users">,
  patch: Partial<Pick<Doc<"algorithmTrainerSettings">, "newPerDay" | "reviewsPerDay" | "focus">>,
) {
  const row = await ctx.db
    .query("algorithmTrainerSettings")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .first();
  const updatedAt = Date.now();
  if (row) await ctx.db.patch(row._id, { ...patch, updatedAt });
  else {
    await ctx.db.insert("algorithmTrainerSettings", {
      userId,
      ...DEFAULT_LIMITS,
      ...patch,
      updatedAt,
    });
  }
}

export const updateLimits = mutation({
  args: { newPerDay: v.number(), reviewsPerDay: v.number() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    for (const name of ["newPerDay", "reviewsPerDay"] as const) {
      const { min, max } = LIMIT_BOUNDS[name];
      if (!Number.isInteger(args[name]) || args[name] < min || args[name] > max) {
        throw new Error(`Choose a whole number from ${min} to ${max}`);
      }
    }
    await saveSettings(ctx, user._id, args);
  },
});

/** Chooses the set that Learn New draws from. */
export const setFocus = mutation({
  args: { focus: focusValidator },
  handler: async (ctx, { focus }) => {
    const user = await requireUser(ctx);
    if (focus.kind === "set") {
      if (!(await ctx.db.get(focus.setId))?.isPublished) throw new Error("Set not found");
    } else {
      const set = await ctx.db.get(focus.customSetId);
      if (!set || set.userId !== user._id) throw new Error("Custom set not found");
    }
    await saveSettings(ctx, user._id, { focus });
  },
});

import { v } from "convex/values";

export const ratingValidator = v.union(
  v.literal("again"),
  v.literal("hard"),
  v.literal("good"),
  v.literal("easy"),
);

export const practiceModeValidator = v.union(
  v.literal("due"),
  v.literal("learn"),
  v.literal("weak"),
  v.literal("revision"),
  v.literal("custom"),
);

/** The user's local calendar day; see lib/algorithms/day.ts. */
export const dayValidator = v.object({
  key: v.string(),
  start: v.number(),
  end: v.number(),
});

/** A catalogue case, or an algorithm the user wrote in one of their sets. */
export const algorithmRefValidator = v.union(
  v.object({ kind: v.literal("case"), caseId: v.id("algorithmCases") }),
  v.object({
    kind: v.literal("custom"),
    customSetId: v.id("customAlgorithmSets"),
    algorithmId: v.string(),
  }),
);

export const focusValidator = v.union(
  v.object({
    kind: v.literal("set"),
    setId: v.id("algorithmSets"),
    starterOnly: v.boolean(),
  }),
  v.object({ kind: v.literal("custom"), customSetId: v.id("customAlgorithmSets") }),
);

/** The progress columns a review or "Already Known" can change. */
export const progressSnapshotValidator = v.object({
  learningStage: v.union(
    v.literal("new"),
    v.literal("learning"),
    v.literal("reviewing"),
    v.literal("mastered"),
  ),
  stability: v.number(),
  difficulty: v.number(),
  learningStep: v.number(),
  consecutiveCorrect: v.number(),
  recentRatings: v.array(ratingValidator),
  interval: v.number(),
  nextReviewDate: v.number(),
  reviewCount: v.number(),
  lapseCount: v.number(),
  lastReviewedAt: v.number(),
  masteredAt: v.optional(v.number()),
  accuracyRate: v.number(),
  recognitionTimes: v.array(v.number()),
  recallTimes: v.optional(v.array(v.number())),
});

export const knownValidator = v.object({
  at: v.number(),
  /** Undo is offered until the first review after marking. */
  reviewCount: v.number(),
  /** Absent when the algorithm hadn't been started. */
  previous: v.optional(progressSnapshotValidator),
});

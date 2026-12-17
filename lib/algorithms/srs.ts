/**
 * The trainer's spaced-repetition engine: the FSRS-5 memory model (stability,
 * difficulty, retrievability) plus rules for motor learning. Pure and
 * deterministic, so the server schedules with it and the client previews the
 * same intervals on the grade buttons.
 *
 * Where it differs from a flashcard FSRS:
 * - A new algorithm needs two spaced recalls in the session and one on a later
 *   day before it enters long-term review; hands need sleep as much as heads.
 * - Intervals stop at MAX_INTERVAL_DAYS, because execution fades even when the
 *   case is still recognised.
 * - Practising something that isn't due never lengthens its interval. Only
 *   forgetting it changes the schedule.
 */

import { DAY_MS, dueInDays, type TrainerDay } from "./day";

export const RATINGS = ["again", "hard", "good", "easy"] as const;
export type Rating = (typeof RATINGS)[number];
export type Stage = "new" | "learning" | "reviewing" | "mastered";

/** FSRS-5 default weights. */
const W = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575,
  0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655,
  0.6621,
] as const;

/** Forgetting-curve shape; at `elapsed === stability` predicted recall is 90%. */
const DECAY = -0.5;
const FACTOR = 19 / 81;

export const MAX_INTERVAL_DAYS = 90;
export const MASTERY_STABILITY_DAYS = 30;
export const MASTERY_STREAK = 4;
export const KNOWN_CHECK_DAYS = 7;
export const STUCK_LAPSES = 6;
export const RECENT_RATINGS = 10;

/** Steps 0 and 1 are same-session recalls; the final step is on a later day. */
const FINAL_STEP = 2;
const RELEARN_STEP = 1;
/** FSRS gives an easy first recall about 16 days, too long to trust a new algorithm. */
const MAX_FIRST_INTERVAL = 7;
const MIN_STABILITY = 0.5;
const FUZZ = 0.05;

const GRADE: Record<Rating, number> = { again: 1, hard: 2, good: 3, easy: 4 };

export interface MemoryState {
  stage: Stage;
  /** Days until predicted recall falls to 90%. */
  stability: number;
  /** 1 (easy to keep) to 10 (hard to keep). */
  difficulty: number;
  learningStep: number;
  /** Days between the last scheduling review and the next. */
  interval: number;
  dueAt: number;
  /** When the schedule last changed; extra practice doesn't move it. */
  lastReviewedAt: number;
  /** Every recorded answer, including extra practice. Doubles as the write version. */
  reviewCount: number;
  lapseCount: number;
  /** Successful spaced reviews since the last lapse. */
  consecutiveCorrect: number;
  recentRatings: Rating[];
  masteredAt?: number;
}

export interface ReviewContext {
  now: number;
  day: TrainerDay;
  /** Stable item id; spreads long intervals without randomness. */
  seed: string;
}

export interface ReviewResult {
  state: MemoryState;
  correct: boolean;
  /** False for extra practice that left the schedule alone. */
  scheduled: boolean;
  /** True when this was a real memory test after at least a day. */
  spaced: boolean;
}

const clamp = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, n));

/** Hard still means the algorithm was recalled; only Again is a failure. */
export function isCorrect(rating: Rating): boolean {
  return rating !== "again";
}

/** Predicted probability of recall after `elapsedDays`. */
export function retrievability(stability: number, elapsedDays: number): number {
  return Math.pow(
    1 + (FACTOR * Math.max(0, elapsedDays)) / Math.max(stability, MIN_STABILITY),
    DECAY,
  );
}

export function predictedRecall(state: MemoryState, at: number): number {
  return retrievability(state.stability, (at - state.lastReviewedAt) / DAY_MS);
}

export function isDue(state: Pick<MemoryState, "stage" | "dueAt">, day: TrainerDay): boolean {
  return state.stage !== "new" && state.dueAt < day.end;
}

/** Catalogue difficulty (1-10) as a starting FSRS difficulty, pulled towards the middle. */
export function initialDifficulty(caseDifficulty: number | undefined): number {
  return clamp(5 + ((caseDifficulty ?? 5) - 5) * 0.6, 1, 10);
}

function nextDifficulty(difficulty: number, rating: Rating): number {
  const delta = -W[6] * (GRADE[rating] - 3);
  const damped = difficulty + (delta * (10 - difficulty)) / 9;
  const easiest = W[4] - Math.exp(W[5] * 3) + 1;
  return clamp(W[7] * easiest + (1 - W[7]) * damped, 1, 10);
}

function stabilityAfterRecall(s: number, d: number, r: number, rating: Rating): number {
  const bonus = rating === "hard" ? W[15] : rating === "easy" ? W[16] : 1;
  return (
    s *
    (1 +
      Math.exp(W[8]) *
        (11 - d) *
        Math.pow(s, -W[9]) *
        (Math.exp(W[10] * (1 - r)) - 1) *
        bonus)
  );
}

function stabilityAfterLapse(s: number, d: number, r: number): number {
  const next =
    W[11] *
    Math.pow(d, -W[12]) *
    (Math.pow(s + 1, W[13]) - 1) *
    Math.exp(W[14] * (1 - r));
  return clamp(next, MIN_STABILITY, s);
}

/** Deterministic multiplier in [1 - FUZZ, 1 + FUZZ] (FNV-1a). */
function fuzz(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return 1 - FUZZ + ((hash >>> 0) / 0xffffffff) * 2 * FUZZ;
}

function intervalFor(stability: number, state: MemoryState, seed: string): number {
  const days =
    stability > 7 ? stability * fuzz(`${seed}:${state.reviewCount}`) : stability;
  return clamp(Math.round(days), 1, MAX_INTERVAL_DAYS);
}

/** State of an algorithm the user has just started learning. */
export function startLearningState(now: number, caseDifficulty?: number): MemoryState {
  return {
    stage: "learning",
    stability: MIN_STABILITY,
    difficulty: initialDifficulty(caseDifficulty),
    learningStep: 0,
    interval: 0,
    dueAt: now,
    lastReviewedAt: now,
    reviewCount: 0,
    lapseCount: 0,
    consecutiveCorrect: 0,
    recentRatings: [],
  };
}

/**
 * Days until each "Already Known" check-up. Checks start after a week and are
 * spread out, so marking a whole set doesn't make it all due on one day.
 */
export function knownCheckDays(index: number, total: number): number {
  const perDay = Math.max(10, Math.ceil(total / 28));
  return KNOWN_CHECK_DAYS + Math.floor(index / perDay);
}

/** Moves an algorithm to review on the user's word, keeping its counters. */
export function markKnownState(
  previous: MemoryState | null,
  ctx: { now: number; day: TrainerDay; checkInDays: number; caseDifficulty?: number },
): MemoryState {
  const base = previous ?? startLearningState(ctx.now, ctx.caseDifficulty);
  return {
    ...base,
    stage: "reviewing",
    stability: ctx.checkInDays,
    learningStep: 0,
    interval: ctx.checkInDays,
    dueAt: dueInDays(ctx.day, ctx.checkInDays),
    lastReviewedAt: ctx.now,
  };
}

function reviewLearning(state: MemoryState, rating: Rating, ctx: ReviewContext): MemoryState {
  const onFinalStep = state.learningStep >= FINAL_STEP;

  if (rating === "again") {
    return {
      ...state,
      learningStep: 0,
      interval: 0,
      dueAt: ctx.now,
      lastReviewedAt: ctx.now,
      difficulty: onFinalStep ? nextDifficulty(state.difficulty, rating) : state.difficulty,
    };
  }

  if (!onFinalStep) {
    const step = rating === "hard" ? state.learningStep : state.learningStep + 1;
    const doneForToday = step >= FINAL_STEP;
    return {
      ...state,
      learningStep: step,
      interval: doneForToday ? 1 : 0,
      dueAt: doneForToday ? dueInDays(ctx.day, 1) : ctx.now,
      lastReviewedAt: ctx.now,
    };
  }

  const difficulty = nextDifficulty(state.difficulty, rating);
  if (rating === "hard") {
    return {
      ...state,
      difficulty,
      interval: 1,
      dueAt: dueInDays(ctx.day, 1),
      lastReviewedAt: ctx.now,
    };
  }

  // A relearned algorithm keeps what survived the lapse; a new one starts fresh.
  const first = Math.min(W[GRADE[rating] - 1], MAX_FIRST_INTERVAL);
  const stability =
    state.lapseCount > 0
      ? Math.max(
          first,
          stabilityAfterRecall(
            state.stability,
            state.difficulty,
            predictedRecall(state, ctx.now),
            rating,
          ),
        )
      : first;
  const interval = intervalFor(stability, state, ctx.seed);
  return {
    ...state,
    stage: "reviewing",
    stability,
    difficulty,
    learningStep: 0,
    interval,
    dueAt: dueInDays(ctx.day, interval),
    lastReviewedAt: ctx.now,
    consecutiveCorrect: 1,
  };
}

function reviewLongTerm(state: MemoryState, rating: Rating, ctx: ReviewContext): MemoryState {
  const recall = predictedRecall(state, ctx.now);
  const difficulty = nextDifficulty(state.difficulty, rating);

  if (rating === "again") {
    return {
      ...state,
      stage: "learning",
      stability: stabilityAfterLapse(state.stability, state.difficulty, recall),
      difficulty,
      learningStep: RELEARN_STEP,
      interval: 0,
      dueAt: ctx.now,
      lastReviewedAt: ctx.now,
      lapseCount: state.lapseCount + 1,
      consecutiveCorrect: 0,
      masteredAt: undefined,
    };
  }

  const stability = stabilityAfterRecall(state.stability, state.difficulty, recall, rating);
  const consecutiveCorrect = state.consecutiveCorrect + 1;
  const interval = intervalFor(stability, state, ctx.seed);
  const mastered =
    state.stage === "mastered" ||
    (stability >= MASTERY_STABILITY_DAYS && consecutiveCorrect >= MASTERY_STREAK);
  return {
    ...state,
    stage: mastered ? "mastered" : "reviewing",
    stability,
    difficulty,
    interval,
    dueAt: dueInDays(ctx.day, interval),
    lastReviewedAt: ctx.now,
    consecutiveCorrect,
    masteredAt: mastered ? (state.masteredAt ?? ctx.now) : undefined,
  };
}

/** Applies one graded recall. The only place a schedule changes. */
export function applyReview(
  state: MemoryState,
  rating: Rating,
  ctx: ReviewContext,
): ReviewResult {
  const due = isDue(state, ctx.day);
  const scheduled = due || rating === "again";
  const longTerm = state.stage === "reviewing" || state.stage === "mastered";
  const next = !scheduled
    ? state
    : longTerm
      ? reviewLongTerm(state, rating, ctx)
      : reviewLearning(state, rating, ctx);

  return {
    state: {
      ...next,
      reviewCount: state.reviewCount + 1,
      recentRatings: [...state.recentRatings, rating].slice(-RECENT_RATINGS),
    },
    correct: isCorrect(rating),
    scheduled,
    spaced: due && (longTerm || state.learningStep >= FINAL_STEP),
  };
}

/** What each grade button would do, for its caption. */
export function previewIntervals(
  state: MemoryState,
  ctx: ReviewContext,
): Record<Rating, { days: number; scheduled: boolean }> {
  const preview = (rating: Rating) => {
    const result = applyReview(state, rating, ctx);
    return { days: result.state.interval, scheduled: result.scheduled };
  };
  return {
    again: preview("again"),
    hard: preview("hard"),
    good: preview("good"),
    easy: preview("easy"),
  };
}

/** Columns written before the FSRS engine existed. */
export interface LegacySchedule {
  learningStage: Stage;
  interval: number;
  easeFactor?: number;
  reviewCount: number;
  lapseCount: number;
}

/** Converts SM-2 scheduling into an equivalent memory state. */
export function fromLegacy(
  row: LegacySchedule,
): Pick<MemoryState, "stability" | "difficulty" | "learningStep" | "consecutiveCorrect"> {
  return {
    stability: clamp(row.interval, MIN_STABILITY, MAX_INTERVAL_DAYS),
    // Ease ran from 1.3 (hardest) to 3.5; its default of 2.5 is average difficulty.
    difficulty: clamp(5 + (2.5 - (row.easeFactor ?? 2.5)) * (5 / 1.2), 1, 10),
    learningStep:
      row.learningStage === "learning" && row.reviewCount > 0 ? FINAL_STEP : 0,
    consecutiveCorrect: clamp(row.reviewCount - row.lapseCount, 0, MASTERY_STREAK - 1),
  };
}

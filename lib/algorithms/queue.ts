/**
 * Which algorithms each practice mode contains. Every mode has its own rule;
 * none of them is "everything, filtered".
 */

import type { TrainerDay } from "./day";
import { formatSeconds } from "./format";
import type { RecallSpeed } from "./recall-speed";
import { isDue, predictedRecall, STUCK_LAPSES, type MemoryState } from "./srs";

export const PRACTICE_MODES = ["due", "learn", "weak", "revision", "custom"] as const;
export type PracticeMode = (typeof PRACTICE_MODES)[number];

export const DEFAULT_LIMITS = { newPerDay: 3, reviewsPerDay: 30 };
export const LIMIT_BOUNDS = {
  newPerDay: { min: 0, max: 20 },
  reviewsPerDay: { min: 5, max: 200 },
};
export const WEAK_SESSION_SIZE = 15;

export interface TrainerLimits {
  newPerDay: number;
  reviewsPerDay: number;
}

export interface QueueEntry {
  key: string;
  state: MemoryState;
  /** How fast its case is recognised, when enough recalls have been timed. */
  speed?: RecallSpeed | null;
}

const byKey = (a: { key: string }, b: { key: string }) =>
  a.key < b.key ? -1 : a.key > b.key ? 1 : 0;

/**
 * Due algorithms in the order they should be reviewed: unfinished learning
 * first, then whatever is most likely to be forgotten. The daily limit only
 * holds back long-term reviews, so today's learning can always be completed.
 */
export function selectDue<T extends QueueEntry>(
  entries: T[],
  day: TrainerDay,
  reviewsLeft: number,
): T[] {
  const due = entries.filter((e) => isDue(e.state, day));
  const learning = due
    .filter((e) => e.state.stage === "learning")
    .sort((a, b) => a.state.dueAt - b.state.dueAt || byKey(a, b));
  const reviews = due
    .filter((e) => e.state.stage !== "learning")
    .sort(
      (a, b) =>
        predictedRecall(a.state, day.start) - predictedRecall(b.state, day.start) ||
        byKey(a, b),
    );
  return [...learning, ...reviews.slice(0, Math.max(0, reviewsLeft))];
}

export interface Weakness {
  /** Forgotten too often, or remembered but recognised slowly. */
  kind: "memory" | "speed";
  /** 0-1; higher needs attention sooner. */
  score: number;
  reason: string;
  /** Forgotten so often that another algorithm may suit the user better. */
  stuck: boolean;
}

/**
 * Why an algorithm counts as weak, or null when the evidence says it's fine.
 * Forgetting outranks slow recognition: there's no point timing a recall that
 * doesn't happen.
 */
export function assessWeakness(
  state: MemoryState,
  speed?: RecallSpeed | null,
): Weakness | null {
  if (state.stage === "new") return null;
  return assessMemory(state) ?? assessSpeed(speed);
}

function assessSpeed(speed: RecallSpeed | null | undefined): Weakness | null {
  if (!speed?.slow || speed.baselineMs === null) return null;
  return {
    kind: "speed",
    // Below a typical memory weakness: 1.5x the set's time scores 0.125, 3x scores 0.5.
    score: Math.min(0.5, (speed.medianMs / speed.baselineMs - 1) / 4),
    reason: `Slow to recognise: ${formatSeconds(speed.medianMs)}, against ${formatSeconds(speed.baselineMs)} for this set`,
    stuck: false,
  };
}

function assessMemory(state: MemoryState): Weakness | null {
  const recent = state.recentRatings;
  const lastFive = recent.slice(-5);
  const recentFails = lastFive.filter((r) => r === "again").length;
  const recovered =
    recent.length >= 3 && recent.slice(-3).every((r) => r === "good" || r === "easy");
  if (recovered || (recentFails === 0 && state.lapseCount < 2)) return null;

  const failRate = recent.length
    ? recent.filter((r) => r === "again").length / recent.length
    : 0;
  const reason =
    recentFails === 0
      ? `Forgotten ${state.lapseCount} times`
      : lastFive.length === 1
        ? "Missed on the last try"
        : `Missed ${recentFails} of the last ${lastFive.length} tries`;
  return {
    kind: "memory",
    score: failRate * 0.6 + (Math.min(state.lapseCount, STUCK_LAPSES) / STUCK_LAPSES) * 0.4,
    reason,
    stuck: state.lapseCount >= STUCK_LAPSES,
  };
}

export function selectWeak<T extends QueueEntry>(
  entries: T[],
  limit = WEAK_SESSION_SIZE,
): Array<T & { weakness: Weakness }> {
  return entries
    .flatMap((entry) => {
      const weakness = assessWeakness(entry.state, entry.speed);
      return weakness ? [{ ...entry, weakness }] : [];
    })
    .sort((a, b) => b.weakness.score - a.weakness.score || byKey(a, b))
    .slice(0, limit);
}

export interface NewCandidate {
  isStarter: boolean;
  frequency: number;
  difficulty: number;
  order: number;
}

/** Learning order: starter cases, then the most common, then the easiest. */
export function compareNew(a: NewCandidate, b: NewCandidate): number {
  return (
    Number(b.isStarter) - Number(a.isStarter) ||
    b.frequency - a.frequency ||
    a.difficulty - b.difficulty ||
    a.order - b.order
  );
}

/** New algorithms still allowed today. A review backlog pauses new material. */
export function newAllowance(
  limits: TrainerLimits,
  learnedToday: number,
  reviewBacklog: number,
): number {
  if (reviewBacklog > limits.reviewsPerDay) return 0;
  return Math.max(0, limits.newPerDay - learnedToday);
}

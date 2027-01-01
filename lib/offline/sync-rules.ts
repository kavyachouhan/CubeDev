/**
 * Rules shared by the offline outbox (browser) and convex/solveSync.ts
 * (server), so both sides agree on what a valid operation is.
 * Pure: no browser or Convex imports.
 */

/** Operations per upload. Small enough for one Convex transaction. */
export const MAX_SYNC_BATCH = 100;

/** `ConvexError` code: nobody, or somebody else, is signed in. */
export const SYNC_AUTH_ERROR = "sync_auth";

/** Why practice older than MAX_TRAINER_ANSWER_AGE_MS is refused: retrying can't help. */
export const TRAINER_TOO_OLD_REASON =
  "Practised more than a week before it could sync, so it no longer counts.";

/** Where solves go when their session was deleted on another device. */
export const RECOVERED_SESSION_NAME = "Recovered offline solves";

/** How far back an offline solve may be dated. Older dates are clamped. */
export const MAX_SOLVE_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** Allowance for a device clock that runs slightly fast. */
export const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;
/** No real attempt is longer than a day (multi-blind is capped at an hour). */
export const MAX_SOLVE_TIME_MS = 24 * 60 * 60 * 1000;

const CLIENT_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

export function isValidClientId(id: string): boolean {
  return CLIENT_ID_PATTERN.test(id);
}

/** Raw times are whole or fractional milliseconds, never negative. */
export function isValidSolveTime(time: number): boolean {
  return Number.isFinite(time) && time >= 0 && time <= MAX_SOLVE_TIME_MS;
}

/**
 * The date stored for a solve recorded at `solvedAt` by the client and
 * uploaded at `now`. Keeps offline solves on the day they happened, but never
 * trusts a clock that is far in the future or the distant past.
 */
export function clampSolvedAt(solvedAt: number, now: number): number {
  if (!Number.isFinite(solvedAt)) return now;
  if (solvedAt > now + MAX_CLOCK_SKEW_MS) return now;
  if (solvedAt < now - MAX_SOLVE_AGE_MS) return now;
  return Math.min(solvedAt, now);
}

/**
 * How late a trainer answer may arrive and still move the schedule. Past
 * this, memory has moved on and the answer would schedule from a stale
 * picture, so it is refused instead.
 */
export const MAX_TRAINER_ANSWER_AGE_MS = 7 * 24 * 60 * 60 * 1000;

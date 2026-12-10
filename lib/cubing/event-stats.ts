/**
 * Per-event statistics for a user's solves, computed the same way for the
 * pre-computed Convex stats table and anywhere else that needs them.
 */

import {
  averageOfN,
  compareMbld,
  officialResultMs,
  roundToCentisMs,
  solveFinalTime,
  truncToCentisMs,
  type SolveFacts,
} from "./penalty";

export interface StatsSolve extends SolveFacts {
  solveDate: number;
}

export interface EventStats {
  totalSolves: number;
  totalNonDnfSolves: number;
  bestSingle?: number;
  bestAo5?: number;
  bestAo12?: number;
  bestAo100?: number;
  overallAverage?: number;
  bestMbld?: { solved: number; attempted: number; timeMs: number };
  firstSolveDate?: number;
  lastSolveDate?: number;
  activeDays: number;
}

/** Best (lowest) non-DNF rolling average of n, or undefined. */
export function bestAverageOfN(times: readonly number[], n: number): number | undefined {
  let best: number | undefined;
  for (let end = n; end <= times.length; end++) {
    const avg = averageOfN(times.slice(end - n, end), n);
    if (avg !== null && isFinite(avg) && (best === undefined || avg < best)) {
      best = avg;
    }
  }
  return best;
}

export function computeEventStats(solves: readonly StatsSolve[]): EventStats {
  const ordered = [...solves].sort((a, b) => a.solveDate - b.solveDate);
  const times = ordered.map((s) => truncToCentisMs(solveFinalTime(s)));
  const valid = times.filter((t) => isFinite(t));

  const mbldResults = ordered
    .filter((s) => s.mbld)
    .map((s) => ({ ...s.mbld!, timeMs: officialResultMs(s.time, { eventId: "333mbf" }) }));
  const isMulti = mbldResults.length > 0;
  const bestMbld = isMulti
    ? [...mbldResults].sort(compareMbld)[0]
    : undefined;

  const days = new Set(
    ordered.map((s) => new Date(s.solveDate).toISOString().slice(0, 10)),
  );

  return {
    totalSolves: ordered.length,
    totalNonDnfSolves: valid.length,
    bestSingle: valid.length > 0 ? Math.min(...valid) : undefined,
    // Multi-Blind has no averages (WCA ranks single attempts only).
    bestAo5: isMulti ? undefined : bestAverageOfN(times, 5),
    bestAo12: isMulti ? undefined : bestAverageOfN(times, 12),
    bestAo100: isMulti ? undefined : bestAverageOfN(times, 100),
    overallAverage:
      valid.length > 0
        ? roundToCentisMs(valid.reduce((a, b) => a + b, 0) / valid.length)
        : undefined,
    bestMbld,
    firstSolveDate: ordered[0]?.solveDate,
    lastSolveDate: ordered[ordered.length - 1]?.solveDate,
    activeDays: days.size,
  };
}

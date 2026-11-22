/**
 * Personal-best detection for the latest solve: a new best single, Ao5, Ao12
 * or Ao100 (in that order of priority). Uses the shared WCA averaging.
 */

import { averageOfN, truncToCentisMs } from "./penalty";

export type PersonalBestType = "single" | "ao5" | "ao12" | "ao100";

interface PbSolve {
  id: string;
  finalTime: number;
  timestamp: Date;
}

const AVERAGE_SIZES = [
  ["ao5", 5],
  ["ao12", 12],
  ["ao100", 100],
] as const;

/**
 * Whether `lastSolveId` (the most recent solve) set a personal best. Ties
 * with the previous best single count as a PB; averages must strictly beat
 * every earlier window.
 */
export function detectPersonalBest(
  history: readonly PbSolve[],
  lastSolveId: string,
): { type: PersonalBestType; value: number } | null {
  const ordered = [...history].sort(
    (a, b) => a.timestamp.getTime() - b.timestamp.getTime(),
  );
  const last = ordered[ordered.length - 1];
  if (!last || last.id !== lastSolveId) return null;

  const times = ordered.map((s) => truncToCentisMs(s.finalTime));

  const lastTime = times[times.length - 1];
  if (isFinite(lastTime)) {
    const best = Math.min(...times.filter((t) => isFinite(t)));
    if (lastTime === best) return { type: "single", value: lastTime };
  }

  for (const [type, n] of AVERAGE_SIZES) {
    if (times.length < n) continue;
    const current = averageOfN(times, n);
    if (current === null || !isFinite(current)) continue;
    let isBest = true;
    for (let end = n; end < times.length; end++) {
      const previous = averageOfN(times.slice(end - n, end), n);
      if (previous !== null && previous <= current) {
        isBest = false;
        break;
      }
    }
    if (isBest) return { type, value: current };
  }

  return null;
}

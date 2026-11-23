/**
 * Decoding and formatting of WCA result values, as documented in the WCA
 * results export README (https://www.worldcubeassociation.org/export/results):
 *
 *  - -1 = DNF, -2 = DNS, 0 = no result.
 *  - "time" events: centiseconds.
 *  - 333fm: a single is the raw move count; an average is 100 × the mean.
 *  - 333mbf: `0DDTTTTTMM` (difference = 99 - DD, TTTTT = seconds with 99999
 *    meaning unknown, MM = missed). The legacy `1SSAATTTTT` format is also
 *    decoded (solved = 99 - SS, attempted = AA).
 */

import type { RankType } from "./types";

export const DNF = -1;
export const DNS = -2;

/** A value that represents a completed result. */
export function isSuccess(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

export interface MultiResult {
  solved: number;
  attempted: number;
  /** Points: solved minus unsolved (Regulation 9f12c). */
  points: number;
  /** Seconds, or null when the time is unknown (TTTTT = 99999). */
  seconds: number | null;
}

/** Decodes a Multi-Blind value. Null for DNF/DNS/no result or bad input. */
export function decodeMulti(value: number): MultiResult | null {
  if (!isSuccess(value) || !Number.isInteger(value)) return null;
  if (value >= 1_000_000_000) {
    // Old style: 1SSAATTTTT
    const solved = 99 - (Math.floor(value / 10_000_000) % 100);
    const attempted = Math.floor(value / 100_000) % 100;
    const time = value % 100_000;
    return {
      solved,
      attempted,
      points: solved - (attempted - solved),
      seconds: time === 99_999 ? null : time,
    };
  }
  // New style: 0DDTTTTTMM
  const points = 99 - (Math.floor(value / 10_000_000) % 100);
  const time = Math.floor(value / 100) % 100_000;
  const missed = value % 100;
  const solved = points + missed;
  return {
    solved,
    attempted: solved + missed,
    points,
    seconds: time === 99_999 ? null : time,
  };
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** Formats centiseconds: "9.87", "1:02.34", "1:02:03.45". */
export function formatCentiseconds(cs: number): string {
  const total = Math.round(cs);
  const hundredths = total % 100;
  const totalSeconds = Math.floor(total / 100);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const frac = `${pad2(seconds)}.${pad2(hundredths)}`;
  if (hours > 0) return `${hours}:${pad2(minutes)}:${frac}`;
  if (minutes > 0) return `${minutes}:${frac}`;
  return `${seconds}.${pad2(hundredths)}`;
}

/** Whole seconds as "m:ss" or "h:mm:ss". */
export function formatSeconds(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}:${pad2(minutes)}:${pad2(seconds)}`;
  return `${minutes}:${pad2(seconds)}`;
}

export function formatMulti(result: MultiResult): string {
  const base = `${result.solved}/${result.attempted}`;
  return result.seconds === null ? base : `${base} ${formatSeconds(result.seconds)}`;
}

/**
 * Formats any WCA value for display. `kind` matters for 333fm, where a single
 * is a move count and an average is stored × 100.
 */
export function formatWcaValue(
  value: number | null | undefined,
  eventId: string,
  kind: RankType,
): string {
  if (value === DNF) return "DNF";
  if (value === DNS) return "DNS";
  if (!isSuccess(value)) return "—";
  if (eventId === "333fm") {
    return kind === "single" ? String(value) : (value / 100).toFixed(2);
  }
  if (eventId === "333mbf" || eventId === "333mbo") {
    const multi = decodeMulti(value);
    return multi ? formatMulti(multi) : "—";
  }
  return formatCentiseconds(value);
}

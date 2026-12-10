/**
 * Round results per the WCA Regulations, article 9f:
 *
 *  - 9f1/9f2: attempts under 10 minutes are truncated to hundredths; attempts
 *    of 10 minutes or more are truncated to whole seconds. Averages and means
 *    under 10 minutes are rounded to the nearest hundredth; averages and means
 *    over 10 minutes are rounded to the nearest second (X.50 becomes X+1).
 *  - 9f8/9f9: average of 5 drops the best and worst attempt; one DNF/DNS may
 *    count as the worst attempt, two or more make the average DNF.
 *  - 9f10/9f11: mean of 3; any DNF/DNS makes the mean DNF.
 *  - 9f7: in "best of" formats, DNF/DNS is the worst possible result.
 *
 * Fewest Moves means are expressed as 100 × the mean, rounded, matching the
 * WCA results export ("Fewest moves averages are stored as 100 times the
 * average, rounded").
 *
 * Values: "time" uses integer centiseconds, "moves" uses integer move counts.
 * DNF and DNS are both `Infinity` here: they rank identically (9f7, 9f9).
 */

import { parseManualTime } from "@/lib/cubing/penalty";

export type RoundFormat = "ao5" | "mo3" | "bo3" | "bo2" | "bo1";
export type ResultUnit = "time" | "moves";

export const FORMAT_ATTEMPTS: Record<RoundFormat, number> = {
  ao5: 5,
  mo3: 3,
  bo3: 3,
  bo2: 2,
  bo1: 1,
};

export const TEN_MINUTES_CS = 60_000;

/** WCA limit for a Fewest Moves solution. */
export const FMC_MAX_MOVES = 80;

export function isMeanFormat(format: RoundFormat): boolean {
  return format === "ao5" || format === "mo3";
}

/** Truncates an attempt per 9f1/9f2. */
export function truncateAttemptCs(cs: number): number {
  if (!Number.isFinite(cs)) return cs;
  const whole = Math.floor(cs);
  return whole >= TEN_MINUTES_CS ? Math.floor(whole / 100) * 100 : whole;
}

/**
 * Rounds the mean of integer values without floating-point drift. Halves
 * round up (9f2). Times return centiseconds; moves return 100 × the mean.
 */
export function roundedMean(sum: number, count: number, unit: ResultUnit): number {
  if (unit === "moves") {
    return Math.floor((200 * sum + count) / (2 * count));
  }
  if (sum >= TEN_MINUTES_CS * count) {
    return Math.floor((sum + 50 * count) / (100 * count)) * 100;
  }
  return Math.floor((2 * sum + count) / (2 * count));
}

/**
 * The ranking result of a complete round. Returns `Infinity` for DNF and
 * null when the number of attempts doesn't match the format.
 */
export function computeRoundResult(
  format: RoundFormat,
  attempts: readonly number[],
  unit: ResultUnit = "time",
): number | null {
  if (attempts.length !== FORMAT_ATTEMPTS[format]) return null;
  switch (format) {
    case "ao5": {
      const failed = attempts.filter((a) => !Number.isFinite(a)).length;
      if (failed > 1) return Infinity;
      const counting = [...attempts].sort((a, b) => a - b).slice(1, 4);
      return roundedMean(
        counting.reduce((sum, a) => sum + a, 0),
        3,
        unit,
      );
    }
    case "mo3": {
      if (attempts.some((a) => !Number.isFinite(a))) return Infinity;
      return roundedMean(
        attempts.reduce((sum, a) => sum + a, 0),
        3,
        unit,
      );
    }
    case "bo3":
    case "bo2":
    case "bo1":
      return Math.min(...attempts);
  }
}

/** Best and worst possible result when exactly one attempt remains. */
export function possibleRange(
  format: RoundFormat,
  entered: readonly number[],
  unit: ResultUnit = "time",
): { best: number; worst: number } | null {
  if (entered.length !== FORMAT_ATTEMPTS[format] - 1) return null;
  const best = computeRoundResult(format, [...entered, 1], unit);
  const worst = computeRoundResult(format, [...entered, Infinity], unit);
  if (best === null || worst === null) return null;
  return { best, worst };
}

export type Requirement =
  | { kind: "guaranteed" }
  | { kind: "impossible" }
  /** The last attempt must be this value or better. */
  | { kind: "max"; value: number };

const SEARCH_CEILING = 1_000_000_000;

/**
 * What the final attempt must be for the round result to reach `target`.
 * `strict` means the result must be strictly better than the target (as for
 * "sub-X" goals); otherwise equal also counts. Exact: the search runs the
 * real rounding function over every integer value.
 */
export function requiredForTarget(
  format: RoundFormat,
  entered: readonly number[],
  target: number,
  options: { unit?: ResultUnit; strict?: boolean } = {},
): Requirement | null {
  const { unit = "time", strict = false } = options;
  if (entered.length !== FORMAT_ATTEMPTS[format] - 1) return null;

  const resultWith = (last: number) =>
    computeRoundResult(
      format,
      [...entered, unit === "time" ? truncateAttemptCs(last) : last],
      unit,
    ) as number;
  const meets = (result: number) => (strict ? result < target : result <= target);

  if (meets(resultWith(Infinity))) return { kind: "guaranteed" };
  if (!meets(resultWith(1))) return { kind: "impossible" };

  // Results never improve as the last attempt gets slower, so binary search
  // for the largest value that still meets the target.
  let lo = 1;
  let hi = SEARCH_CEILING;
  if (meets(resultWith(hi))) return { kind: "guaranteed" };
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (meets(resultWith(mid))) lo = mid;
    else hi = mid;
  }
  return { kind: "max", value: unit === "time" ? truncateAttemptCs(lo) : lo };
}

export type CutoffStatus = "met" | "missed" | "pending";

/**
 * Cutoff check: a competitor proceeds to the remaining attempts only with a
 * result strictly better than the cutoff ("< X" on the WCA website) within
 * the first `cutoffAttempts` attempts. `null` entries are not yet done.
 */
export function cutoffStatus(
  attempts: readonly (number | null)[],
  cutoff: number,
  cutoffAttempts: number,
): CutoffStatus {
  const window = attempts.slice(0, cutoffAttempts);
  if (window.some((a) => a !== null && Number.isFinite(a) && a < cutoff)) {
    return "met";
  }
  const done = window.filter((a) => a !== null).length;
  return done >= cutoffAttempts ? "missed" : "pending";
}

/**
 * Characters a typed time may contain: digits, one optional "m:" part, one
 * decimal point, and an optional "+2". parseManualTime is lenient (it would
 * read "12.3x" as 12.30), so input is checked against this first.
 */
const TIME_INPUT = /^\d*(:\d*)?(\.\d*)?\s*(\+\s*2)?$/;

export type ParsedAttempt =
  | { ok: true; value: number | null; label?: "DNF" | "DNS" }
  | { ok: false; error: string };

/**
 * Parses a typed attempt. Times accept "12.34", "1:02.50", digit shorthand
 * ("1234" → 12.34), "+2" and "DNF"/"DNS". Moves accept a whole number of
 * moves up to 80, or "DNF"/"DNS". Empty input is a not-yet-done attempt.
 */
export function parseAttempt(input: string, unit: ResultUnit): ParsedAttempt {
  const text = input.trim().toLowerCase();
  if (!text) return { ok: true, value: null };
  if (text === "dns") return { ok: true, value: Infinity, label: "DNS" };
  if (text === "dnf") return { ok: true, value: Infinity, label: "DNF" };

  if (unit === "moves") {
    if (!/^\d+$/.test(text)) {
      return { ok: false, error: "Enter a whole number of moves, or DNF" };
    }
    const moves = Number(text);
    if (moves < 1 || moves > FMC_MAX_MOVES) {
      return { ok: false, error: `Moves must be between 1 and ${FMC_MAX_MOVES}` };
    }
    return { ok: true, value: moves };
  }

  if (!TIME_INPUT.test(text)) {
    return { ok: false, error: "Use a time like 12.34 or 1:02.50, or DNF" };
  }
  const parsed = parseManualTime(text);
  if (parsed.error) return { ok: false, error: parsed.error };
  if (parsed.dnfOnly || parsed.penalty === "DNF") {
    return { ok: true, value: Infinity, label: "DNF" };
  }
  if (parsed.rawMs === null || parsed.rawMs <= 0) {
    return { ok: false, error: "Enter a time greater than zero" };
  }
  const ms = parsed.rawMs + (parsed.penalty === "+2" ? 2000 : 0);
  return { ok: true, value: truncateAttemptCs(Math.round(ms / 10)) };
}

/**
 * Parses a target result. Times as for attempts (no penalties); moves as a
 * mean ("30.33", returned × 100) for mean formats or a whole move count for
 * "best of" formats.
 */
export function parseTarget(
  input: string,
  unit: ResultUnit,
  format: RoundFormat,
): { ok: true; value: number | null } | { ok: false; error: string } {
  const text = input.trim();
  if (!text) return { ok: true, value: null };
  if (unit === "moves") {
    if (isMeanFormat(format)) {
      if (!/^\d+(\.\d{1,2})?$/.test(text)) {
        return { ok: false, error: "Enter a mean such as 30.33" };
      }
      return { ok: true, value: Math.round(Number(text) * 100) };
    }
    if (!/^\d+$/.test(text)) {
      return { ok: false, error: "Enter a whole number of moves" };
    }
    return { ok: true, value: Number(text) };
  }
  if (!TIME_INPUT.test(text)) {
    return { ok: false, error: "Enter a target time such as 12.00" };
  }
  const parsed = parseManualTime(text);
  if (parsed.error) return { ok: false, error: parsed.error };
  if (parsed.penalty !== "none" || parsed.rawMs === null || parsed.rawMs <= 0) {
    return { ok: false, error: "Enter a target time such as 12.00" };
  }
  return { ok: true, value: Math.round(parsed.rawMs / 10) };
}

/**
 * Penalty and result maths shared by the Timer, Competitions, Challenge
 * Rooms, stats and the Convex backend.
 *
 * Verified against the WCA Regulations (version April 1, 2026):
 * - A3a1/A4d1/A4d2: inspection under 15s is clean, starting at 15s or later
 *   is +2, at 17s or later is DNF.
 * - A7b4/H1d: time penalties are summed ("T + X = F"), so +2 and +2 is +4.
 * - 9f1/9f2: singles under 10 minutes are truncated to centiseconds; singles
 *   of 10 minutes or more and all Multi-Blind times are truncated to seconds.
 *   Averages and means are rounded (to centiseconds, or seconds over 10 min).
 * - 9f8-9f11: Ao5 drops best and worst and allows one DNF; Mo3 is DNF with
 *   any DNF.
 * - 9f12c/H1a/H1b: Multi-Blind scoring and time limits.
 *
 * The raw facts of an attempt (time on the timer, inspection penalty,
 * manual/judge penalty) are stored separately and only combined here.
 */

export type Penalty = "none" | "+2" | "DNF";

/** The raw facts of one attempt, never pre-combined. */
export interface AttemptFacts {
  /** Time shown on the timer, in ms. */
  rawMs: number;
  /** Penalty the timer applied automatically for overrunning inspection. */
  inspectionPenalty?: Penalty;
  /** Penalty set by the user or judge (buttons, shortcuts, edit modal). */
  penalty: Penalty;
}

/** Anything solve-shaped: stored solves, room solves, local records. */
export interface PenalizedSolve {
  penalty: Penalty;
  inspectionPenalty?: Penalty | null;
}

export const INSPECTION_LIMIT_MS = 15_000;
export const INSPECTION_DNF_MS = 17_000;
export const PLUS_TWO_MS = 2_000;
/** Results at or above this are truncated/rounded to whole seconds (9f2). */
export const TEN_MINUTES_MS = 600_000;

/** Inspection penalty for the time between inspection start and solve start. */
export function inspectionPenalty(elapsedMs: number): Penalty {
  if (elapsedMs >= INSPECTION_DNF_MS) return "DNF";
  if (elapsedMs >= INSPECTION_LIMIT_MS) return "+2";
  return "none";
}

function plusTwoCount(p: PenalizedSolve): number {
  return (
    (p.penalty === "+2" ? 1 : 0) + (p.inspectionPenalty === "+2" ? 1 : 0)
  );
}

/** Whether a solve is a DNF from either its manual or inspection penalty. */
export function isDnfSolve(p: PenalizedSolve): boolean {
  return p.penalty === "DNF" || p.inspectionPenalty === "DNF";
}

/** Total time penalty in ms (0 for a DNF). */
export function plusTwoMs(p: PenalizedSolve): number {
  return isDnfSolve(p) ? 0 : plusTwoCount(p) * PLUS_TWO_MS;
}

/**
 * The single penalty literal to show for a solve, combining both sources:
 * DNF if either is DNF, "+2" if any time penalty applies.
 */
export function effectivePenalty(p: PenalizedSolve): Penalty {
  if (isDnfSolve(p)) return "DNF";
  return plusTwoCount(p) > 0 ? "+2" : "none";
}

/** Final time in ms: Infinity for a DNF, else raw time plus penalties. */
export function computeFinalTime(
  rawMs: number,
  penalty: Penalty,
  inspection?: Penalty | null,
): number {
  const p = { penalty, inspectionPenalty: inspection };
  if (isDnfSolve(p)) return Infinity;
  return rawMs + plusTwoMs(p);
}

/** A stored solve's raw facts, as the backend and caches hold them. */
export interface SolveFacts {
  time: number;
  penalty: Penalty;
  inspectionPenalty?: Penalty | null;
  mbld?: MbldResult | null;
}

/**
 * Final time of a stored solve. A Multi-Blind attempt whose score is DNF
 * (9f12c) is a DNF like any other.
 */
export function solveFinalTime(solve: SolveFacts): number {
  if (solve.mbld && mbldScore(solve.mbld).isDnf) return Infinity;
  return computeFinalTime(solve.time, solve.penalty, solve.inspectionPenalty);
}

export interface ResolvedResult {
  finalMs: number;
  plusTwoMs: number;
  isDnf: boolean;
  penalty: Penalty;
  /** "12.34", "12.34 + 4 = 16.34" (A7b4) or "DNF". */
  display: string;
}

/** Combines an attempt's facts into its final result. */
export function resolveResult(
  facts: AttemptFacts,
  options: FormatOptions = {},
): ResolvedResult {
  const isDnf = isDnfSolve(facts);
  const plus = plusTwoMs(facts);
  const finalMs = computeFinalTime(
    facts.rawMs,
    facts.penalty,
    facts.inspectionPenalty,
  );
  let display: string;
  if (isDnf) display = "DNF";
  else if (plus > 0)
    display = `${formatResult(facts.rawMs, options)} + ${plus / 1000} = ${formatResult(finalMs, options)}`;
  else display = formatResult(facts.rawMs, options);
  return { finalMs, plusTwoMs: plus, isDnf, penalty: effectivePenalty(facts), display };
}

/**
 * - "+2" / "DNF": set the manual penalty.
 * - "clear": remove the manual penalty, keeping an inspection penalty
 *   (toggling a penalty button off).
 * - "OK": an explicit override that also waives the inspection penalty
 *   (Mark OK shortcut, the OK option in solve details).
 */
export type PenaltyCommand = "OK" | "clear" | "+2" | "DNF";

/**
 * The one way to change a recorded attempt's penalty, used by the penalty
 * buttons, keyboard shortcuts and the edit modal alike.
 */
export function markPenalty<T extends AttemptFacts>(
  facts: T,
  command: PenaltyCommand,
): T {
  switch (command) {
    case "OK":
      return { ...facts, penalty: "none", inspectionPenalty: "none" };
    case "clear":
      return { ...facts, penalty: "none" };
    default:
      return { ...facts, penalty: command };
  }
}

// ---------------------------------------------------------------------------
// Truncation, rounding and formatting
// ---------------------------------------------------------------------------

/** Truncate to centiseconds (9f1): 1.265s → 1.26s. */
export function truncToCentisMs(ms: number): number {
  if (!isFinite(ms)) return ms;
  return Math.floor(ms / 10) * 10;
}

/** Round to centiseconds, for averages and means (9f1). */
export function roundToCentisMs(ms: number): number {
  if (!isFinite(ms)) return ms;
  return Math.round(ms / 10) * 10;
}

/** Seconds to ms at centisecond resolution, avoiding float drift. */
export function secondsToCentisMs(seconds: number): number {
  if (!isFinite(seconds)) return seconds;
  return Math.round(seconds * 100) * 10;
}

export interface FormatOptions {
  /** Event id: Multi-Blind times are always whole seconds (9f2). */
  eventId?: string;
  /** Averages and means are rounded, not truncated (9f1/9f2). */
  average?: boolean;
}

/** A single's or average's official value per 9f1/9f2. */
export function officialResultMs(ms: number, options: FormatOptions = {}): number {
  if (!isFinite(ms)) return ms;
  const wholeSeconds = ms >= TEN_MINUTES_MS || options.eventId === "333mbf";
  if (options.average) {
    return wholeSeconds ? Math.round(ms / 1000) * 1000 : roundToCentisMs(ms);
  }
  return wholeSeconds ? Math.floor(ms / 1000) * 1000 : truncToCentisMs(ms);
}

/**
 * Formats a result: "DNF", "12.34", "1:02.34", or whole seconds such as
 * "10:23" / "1:00:00" where 9f2 applies.
 */
export function formatResult(ms: number, options: FormatOptions = {}): string {
  if (!isFinite(ms) || Number.isNaN(ms)) return "DNF";
  const value = officialResultMs(ms, options);
  const wholeSeconds = value >= TEN_MINUTES_MS || options.eventId === "333mbf";

  if (wholeSeconds) {
    const total = Math.floor(value / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const ss = String(s).padStart(2, "0");
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
  }

  const centis = Math.round(value / 10);
  const minutes = Math.floor(centis / 6000);
  const seconds = (centis % 6000) / 100;
  if (minutes > 0) return `${minutes}:${seconds.toFixed(2).padStart(5, "0")}`;
  return seconds.toFixed(2);
}

/** Final time of a solve with a "+" marker when any +2 applies: "14.34+". */
export function formatSolveResult(
  solve: PenalizedSolve & { finalTime: number },
  options: FormatOptions = {},
): string {
  if (isDnfSolve(solve)) return "DNF";
  const text = formatResult(solve.finalTime, options);
  return plusTwoMs(solve) > 0 ? `${text}+` : text;
}

// ---------------------------------------------------------------------------
// Averages
// ---------------------------------------------------------------------------

/** Trimmed count each side for an average of n (5% rounded up, at least 1). */
export function averageTrim(n: number): number {
  return Math.max(1, Math.ceil(n * 0.05));
}

/**
 * WCA-style average of the last n results (DNF = Infinity): drop the best and
 * worst `averageTrim(n)` results and take the mean of the rest. Returns
 * Infinity (DNF) when more results are DNF than can be trimmed, and null when
 * there are fewer than n results. Rounded per 9f1/9f2.
 */
export function averageOfN(results: readonly number[], n: number): number | null {
  if (results.length < n) return null;
  const window = results.slice(-n);
  const trim = averageTrim(n);
  const dnfs = window.filter((t) => !isFinite(t)).length;
  if (dnfs > trim) return Infinity;
  const sorted = [...window].sort((a, b) => a - b);
  const kept = sorted.slice(trim, n - trim);
  return officialResultMs(
    kept.reduce((sum, t) => sum + t, 0) / kept.length,
    { average: true },
  );
}

/** Mean of the last n results; any DNF makes the mean DNF (9f11). */
export function meanOfN(results: readonly number[], n: number): number | null {
  if (results.length < n) return null;
  const window = results.slice(-n);
  if (window.some((t) => !isFinite(t))) return Infinity;
  return officialResultMs(
    window.reduce((sum, t) => sum + t, 0) / n,
    { average: true },
  );
}

/** Best result (DNF = Infinity is the worst, 9f7). */
export function bestOf(results: readonly number[]): number | null {
  if (results.length === 0) return null;
  return Math.min(...results);
}

/** The ranking result of a round in the given format (9f6-9f11). */
export function computeRoundResult(
  results: readonly number[],
  format: "ao5" | "mo3" | "bo3" | "bo1",
): number | null {
  switch (format) {
    case "ao5":
      return averageOfN(results, 5);
    case "mo3":
      return meanOfN(results, 3);
    case "bo3":
    case "bo1":
      return bestOf(results);
  }
}

// ---------------------------------------------------------------------------
// Multi-Blind
// ---------------------------------------------------------------------------

export interface MbldResult {
  solved: number;
  attempted: number;
}

/**
 * Multi-Blind score (9f12c): solved minus unsolved. DNF if the score is
 * below 0 or only one cube (or none) is solved.
 */
export function mbldScore({ solved, attempted }: MbldResult): {
  points: number;
  isDnf: boolean;
} {
  const points = solved - (attempted - solved);
  return { points, isDnf: points < 0 || solved < 2 };
}

/** Multi-Blind time limit (H1b): 10 minutes per cube, at most 60 minutes. */
export function mbldTimeLimitMs(cubes: number): number {
  return Math.min(cubes, 6) * TEN_MINUTES_MS;
}

/**
 * Orders Multi-Blind results (9f12c): more points first, then less time,
 * then fewer unsolved cubes. DNFs sort last.
 */
export function compareMbld(
  a: MbldResult & { timeMs: number },
  b: MbldResult & { timeMs: number },
): number {
  const sa = mbldScore(a);
  const sb = mbldScore(b);
  if (sa.isDnf !== sb.isDnf) return sa.isDnf ? 1 : -1;
  if (sa.points !== sb.points) return sb.points - sa.points;
  const ta = officialResultMs(a.timeMs, { eventId: "333mbf" });
  const tb = officialResultMs(b.timeMs, { eventId: "333mbf" });
  if (ta !== tb) return ta - tb;
  return a.attempted - a.solved - (b.attempted - b.solved);
}

/**
 * How a recorded solve reads in lists and details: "12.34", "14.34+" (any
 * +2, including inspection), "DNF", or a Multi-Blind result "3/4 40:30".
 */
export function formatSolveRecord(solve: {
  time: number;
  finalTime: number;
  penalty: Penalty;
  inspectionPenalty?: Penalty | null;
  mbld?: MbldResult | null;
}): string {
  if (solve.mbld) {
    if (isDnfSolve(solve)) return "DNF";
    return formatMbldResult({ ...solve.mbld, timeMs: solve.time + plusTwoMs(solve) });
  }
  return formatSolveResult(solve);
}

/** "3/4 52:10", or "DNF (1/2 20:01)" (9f2+ recording format). */
export function formatMbldResult(result: MbldResult & { timeMs: number }): string {
  const text = `${result.solved}/${result.attempted} ${formatResult(result.timeMs, { eventId: "333mbf" })}`;
  return mbldScore(result).isDnf ? `DNF (${text})` : text;
}

// ---------------------------------------------------------------------------
// Manual time entry
// ---------------------------------------------------------------------------

export interface ParsedManualTime {
  /** Parsed time in ms (centisecond resolution), or null. */
  rawMs: number | null;
  /** Penalty written in the input ("12.34+2", "DNF(12.34)"), else "none". */
  penalty: Penalty;
  /** The input was only "DNF" with no time. */
  dnfOnly: boolean;
  /** Validation message, empty when valid. */
  error: string;
}

const invalid = (penalty: Penalty, error: string): ParsedManualTime => ({
  rawMs: null,
  penalty,
  dnfOnly: false,
  error,
});

function minutesSeconds(
  minutes: number,
  seconds: number,
  penalty: Penalty,
): ParsedManualTime {
  if (
    isNaN(minutes) ||
    isNaN(seconds) ||
    minutes < 0 ||
    seconds < 0 ||
    seconds >= 60
  ) {
    return invalid(penalty, "Invalid time values");
  }
  return {
    rawMs: secondsToCentisMs(minutes * 60 + seconds),
    penalty,
    dnfOnly: false,
    error: "",
  };
}

/**
 * Parses a typed time. Accepts "12.34", "1:23.45", digit-only shorthands
 * ("5" → 5.00, "123" → 1.23, "1234" → 12.34, "12345" → 1:23.45,
 * "123456" → 12:34.56, longer → minutes:SS.cc), and penalties written as
 * "12.34+2" or "12.34(DNF)" / "DNF".
 */
export function parseManualTime(input: string): ParsedManualTime {
  if (!input.trim()) return invalid("none", "Please enter a time");

  let clean = input.trim().toLowerCase();
  let penalty: Penalty = "none";

  if (clean === "dnf" || clean === "(dnf)") {
    return { rawMs: null, penalty: "DNF", dnfOnly: true, error: "" };
  }

  if (clean.includes("+2") || clean.includes("+ 2")) {
    penalty = "+2";
    clean = clean.replace(/\+\s*2/g, "").trim();
  }

  if (clean.includes("dnf")) {
    penalty = "DNF";
    clean = clean.replace(/\(dnf\)|dnf/g, "").trim();
  }

  clean = clean.replace(/[()]/g, "").trim();
  if (!clean) return { rawMs: null, penalty: "DNF", dnfOnly: true, error: "" };

  if (clean.includes(":")) {
    const parts = clean.split(":");
    if (parts.length !== 2) {
      return invalid(penalty, "Invalid time format. Use MM:SS.mm");
    }
    let secondsPart = parts[1];
    if (!secondsPart.includes(".")) {
      if (secondsPart.length === 1 || secondsPart.length === 2) {
        secondsPart += ".00";
      } else if (secondsPart.length === 3 || secondsPart.length === 4) {
        secondsPart = secondsPart.slice(0, 2) + "." + secondsPart.slice(2);
      }
    }
    return minutesSeconds(parseFloat(parts[0]), parseFloat(secondsPart), penalty);
  }

  if (!clean.includes(".")) {
    const digits = clean.replace(/[^\d]/g, "");
    if (digits.length === 1 || digits.length === 2) {
      clean = digits + ".00";
    } else if (digits.length === 3) {
      clean = digits.slice(0, 1) + "." + digits.slice(1);
    } else if (digits.length === 4) {
      clean = digits.slice(0, 2) + "." + digits.slice(2);
    } else if (digits.length >= 5) {
      const minutesDigits = digits.slice(0, -4);
      const seconds = parseFloat(digits.slice(-4, -2) + "." + digits.slice(-2));
      return minutesSeconds(parseFloat(minutesDigits), seconds, penalty);
    }
  }

  const seconds = parseFloat(clean);
  if (isNaN(seconds) || seconds < 0) {
    return invalid(penalty, "Invalid time format. Use SS.mm or MM:SS.mm");
  }
  return { rawMs: secondsToCentisMs(seconds), penalty, dnfOnly: false, error: "" };
}

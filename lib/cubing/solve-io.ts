/**
 * Reading solves back from storage: localStorage caches, export files and
 * database rows all pass through reviveSolve so they come back canonical.
 *
 * - Legacy event ids (e.g. "333bld") become registry ids ("333bf").
 * - finalTime is recomputed from the raw facts. JSON has no Infinity, so a
 *   cached or exported DNF comes back as `null`, which would otherwise read
 *   as a valid time.
 */

import { normalizeEventId } from "./events";
import { solveFinalTime, type MbldResult, type Penalty } from "./penalty";

const PENALTIES = new Set<Penalty>(["none", "+2", "DNF"]);

function asPenalty(value: unknown): Penalty | undefined {
  return PENALTIES.has(value as Penalty) ? (value as Penalty) : undefined;
}

function asMbld(value: unknown): MbldResult | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { solved, attempted } = value as Record<string, unknown>;
  return typeof solved === "number" && typeof attempted === "number"
    ? { solved, attempted }
    : undefined;
}

export interface RevivableSolve {
  time: number;
  penalty?: unknown;
  inspectionPenalty?: unknown;
  mbld?: unknown;
  finalTime?: unknown;
  event?: string;
}

export function reviveSolve<T extends RevivableSolve>(
  solve: T,
): Omit<T, "penalty" | "inspectionPenalty" | "mbld" | "finalTime"> & {
  penalty: Penalty;
  inspectionPenalty?: Penalty;
  mbld?: MbldResult;
  finalTime: number;
} {
  const penalty = asPenalty(solve.penalty) ?? "none";
  const inspectionPenalty = asPenalty(solve.inspectionPenalty);
  const mbld = asMbld(solve.mbld);
  return {
    ...solve,
    ...(solve.event !== undefined ? { event: normalizeEventId(solve.event) } : {}),
    penalty,
    inspectionPenalty,
    mbld,
    finalTime: solveFinalTime({ time: solve.time, penalty, inspectionPenalty, mbld }),
  };
}

/**
 * JSON-safe copy of a solve for export: DNF final times are written as the
 * string "DNF" rather than JSON's `null`.
 */
export function serializeSolve<T extends { finalTime: number }>(
  solve: T,
): Omit<T, "finalTime"> & { finalTime: number | "DNF" } {
  return { ...solve, finalTime: isFinite(solve.finalTime) ? solve.finalTime : "DNF" };
}

/**
 * Room-specific result display. Room solves store a DNF's final time as
 * MAX_SAFE_INTEGER (see convex/challengeRooms.ts); everything else is the
 * shared result formatting.
 */

import {
  formatResult,
  isDnfSolve,
  plusTwoMs,
  type FormatOptions,
  type PenalizedSolve,
} from "@/lib/cubing/penalty";

const ROOM_DNF_SENTINEL = Number.MAX_SAFE_INTEGER;

/** "DNF" for the room DNF sentinel or Infinity, else the WCA-formatted time. */
export function formatRoomTime(ms: number, options?: FormatOptions): string {
  if (ms >= ROOM_DNF_SENTINEL || !isFinite(ms)) return "DNF";
  return formatResult(ms, options);
}

/** A room solve as listed: "14.34+" for any +2 (inspection included), "DNF". */
export function formatRoomSolve(solve: PenalizedSolve & { finalTime: number }): string {
  if (isDnfSolve(solve)) return "DNF";
  return formatRoomTime(solve.finalTime) + (plusTwoMs(solve) > 0 ? "+" : "");
}

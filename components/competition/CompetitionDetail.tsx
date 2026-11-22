/**
 * Shared result/atmosphere types for the competition simulator.
 *
 * The page component that used to live here was replaced by
 * `CompetitionOverview` (routed at /cube-lab/competitions/[competitionId]);
 * the types stayed behind because most of the simulator imports them.
 */

import {
  solveFinalTime,
  type AttemptFacts,
  type MbldResult,
  type Penalty,
} from "@/lib/cubing/penalty";

export interface RoundResult {
  eventId: string;
  roundNumber: number;
  solves: SolveResult[];
  average: number;
  best: number;
  completedAt: string;
}

export interface SolveResult {
  /** Raw time on the timer. */
  time: number;
  scramble: string;
  /** Judge/manual penalty. */
  penalty: Penalty;
  /** Automatic inspection penalty; kept separate, combined by resolveResult. */
  inspectionViolation: "+2" | "DNF" | null;
  /** Multi-Blind result. */
  mbld?: MbldResult;
}

/** A competition solve as the shared result logic sees it. */
export function solveFacts(solve: SolveResult): AttemptFacts {
  return {
    rawMs: solve.time,
    penalty: solve.penalty,
    inspectionPenalty: solve.inspectionViolation ?? "none",
  };
}

/** Final result of a competition solve (Infinity for DNF). */
export function solveFinal(solve: SolveResult): number {
  return solveFinalTime({
    time: solve.time,
    penalty: solve.penalty,
    inspectionPenalty: solve.inspectionViolation ?? "none",
    mbld: solve.mbld,
  });
}

/** The stored inspection field for a shared-timer inspection penalty. */
export function toInspectionViolation(penalty: Penalty): "+2" | "DNF" | null {
  return penalty === "none" ? null : penalty;
}

export interface AtmosphereSettings {
  crowdNoise: number; // 0-100
  pressure: number; // 0-100
  distractions: boolean;
  timerDelay: boolean; // true = random delay before start
  judgeInteractions: boolean;
}

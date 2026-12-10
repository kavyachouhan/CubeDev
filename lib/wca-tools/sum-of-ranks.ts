/**
 * Sum of Ranks, as implemented in cubingapp (spencerchubb/cubingapp,
 * tanstack/src/routes/sum-of-ranks.tsx):
 *
 *  - Add the person's rank (world, continental or national) in every event
 *    ranked by the chosen type (single or average). Lower is better.
 *  - For an event the person has no rank in, add the number of people ranked
 *    in that event in the same scope.
 *
 * Ranks come from the official WCA API; ranked-person counts come from the
 * unofficial WCA REST API, which is rebuilt daily from the WCA export.
 */

import { hasRanking } from "./events";
import { rankFor } from "./scope";
import type { EventPersonalRecords, RankType, ScopeKind } from "./types";

export interface SorRow {
  eventId: string;
  rank: number | null;
  /** Ranked-person count used as the penalty, when known. */
  penalty: number | null;
  /** What this event adds to the sum; null when the penalty is unknown. */
  contribution: number | null;
  personalBest: number | null;
}

export interface SorResult {
  rows: SorRow[];
  /** Full sum, or null when any needed penalty is unknown. */
  total: number | null;
  /** Sum of the contributions that are known. */
  partialTotal: number;
  /** Events whose penalty was needed but unknown. */
  unknownEvents: string[];
  rankedEvents: number;
}

export function sorEventIds(eventIds: readonly string[], type: RankType): string[] {
  return eventIds.filter((id) => hasRanking(id, type));
}

export function calculateSumOfRanks(input: {
  personalRecords: Record<string, EventPersonalRecords>;
  type: RankType;
  scope: ScopeKind;
  eventIds: readonly string[];
  /** Ranked-person counts per event; absent keys are unknown. */
  totals: Record<string, number> | null;
}): SorResult {
  const rows = sorEventIds(input.eventIds, input.type).map((eventId): SorRow => {
    const pb = input.personalRecords[eventId]?.[input.type];
    const rank = rankFor(pb, input.scope);
    const total = input.totals?.[eventId];
    const penalty = typeof total === "number" ? total : null;
    return {
      eventId,
      rank,
      penalty,
      contribution: rank ?? penalty,
      personalBest: pb?.best ?? null,
    };
  });

  const unknownEvents = rows
    .filter((r) => r.contribution === null)
    .map((r) => r.eventId);
  const partialTotal = rows.reduce((sum, r) => sum + (r.contribution ?? 0), 0);

  return {
    rows,
    total: unknownEvents.length === 0 ? partialTotal : null,
    partialTotal,
    unknownEvents,
    rankedEvents: rows.filter((r) => r.rank !== null).length,
  };
}

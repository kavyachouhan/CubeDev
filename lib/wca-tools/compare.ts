/**
 * Head-to-head comparison of personal records. Lower WCA values are better
 * for every event, including the Multi-Blind encoding ("a smaller decimal
 * value means a better result", WCA export README).
 */

import { isSuccess } from "./result-format";
import type { EventPersonalRecords, RankType } from "./types";

export interface EventComparison {
  eventId: string;
  values: (number | null)[];
  /** Indices of the people with the best result; empty if nobody has one. */
  leaders: number[];
}

export function compareEvent(
  eventId: string,
  people: readonly (Record<string, EventPersonalRecords> | undefined)[],
  type: RankType,
): EventComparison {
  const values = people.map((records) => {
    const best = records?.[eventId]?.[type]?.best;
    return isSuccess(best) ? best : null;
  });
  const finite = values.filter((v): v is number => v !== null);
  if (finite.length === 0) return { eventId, values, leaders: [] };
  const best = Math.min(...finite);
  const leaders = values.flatMap((v, i) => (v === best ? [i] : []));
  return { eventId, values, leaders };
}

/**
 * Events led outright per person. A shared lead counts for nobody, and an
 * event counts only when at least two people have a result in it.
 */
export function countWins(
  comparisons: readonly EventComparison[],
  peopleCount: number,
): number[] {
  const wins = new Array<number>(peopleCount).fill(0);
  for (const c of comparisons) {
    const contenders = c.values.filter((v) => v !== null).length;
    if (contenders >= 2 && c.leaders.length === 1) wins[c.leaders[0]] += 1;
  }
  return wins;
}

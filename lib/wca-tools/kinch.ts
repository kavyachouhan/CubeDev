/**
 * Kinch score, after KinchRanks by Daniel Sheppard (kinch2002,
 * https://www.speedsolving.com/threads/all-round-rankings-kinchranks.53353/)
 * as implemented in cubingapp (spencerchubb/cubingapp,
 * tanstack/src/utils/kinch.ts):
 *
 *  - Per event: 100 × record / personal best, where "record" is the best
 *    result in the chosen scope (world, continent or country).
 *  - Average events: average only; no average scores 0.
 *  - 333bf, 444bf, 555bf, 333fm: the better of the single and average scores.
 *  - 333mbf: points + proportion of the hour left (1 - seconds / 3600), as a
 *    ratio of the personal value to the record's value.
 *  - Overall: the mean over every event in the set, missing events counting 0.
 *
 * Scores are clamped to 100: the records and person endpoints can briefly
 * disagree right after a new record is set.
 */

import { kinchMode } from "./events";
import type { KinchMode } from "./events";
import { decodeMulti, isSuccess } from "./result-format";
import type { EventPersonalRecords, RecordMap, RecordPair } from "./types";

export interface KinchEventScore {
  eventId: string;
  mode: KinchMode;
  score: number;
  /** Which result produced the score. */
  basis: "single" | "average" | null;
  personal: number | null;
  record: number | null;
}

export interface KinchResult {
  overall: number;
  events: KinchEventScore[];
  /** Events with a score above zero. */
  scoredEvents: number;
}

/** Multi-Blind Kinch value: points + proportion of an hour left. */
export function multiKinchValue(value: number): number {
  const multi = decodeMulti(value);
  if (!multi) return 0;
  const seconds = multi.seconds ?? 0;
  return Math.max(multi.points + (1 - seconds / 3600), 0);
}

function ratio(record: number, personal: number): number {
  return Math.min((record / personal) * 100, 100);
}

function lowerIsBetterScore(
  personal: number | undefined,
  record: number | undefined,
): number | null {
  if (!isSuccess(personal)) return null;
  // A personal result with no record in scope means the person holds it.
  if (!isSuccess(record)) return 100;
  return ratio(record, personal);
}

export function kinchEventScore(
  eventId: string,
  personal: EventPersonalRecords | undefined,
  record: RecordPair | undefined,
): KinchEventScore {
  const mode = kinchMode(eventId);
  const empty: KinchEventScore = {
    eventId,
    mode,
    score: 0,
    basis: null,
    personal: null,
    record: null,
  };

  if (mode === "multi") {
    const best = personal?.single?.best;
    if (!isSuccess(best)) return empty;
    const recordValue = record?.single;
    const own = multiKinchValue(best);
    const ref = isSuccess(recordValue) ? multiKinchValue(recordValue) : 0;
    const score = ref > 0 ? Math.min((own / ref) * 100, 100) : 100;
    return {
      ...empty,
      score,
      basis: "single",
      personal: best,
      record: recordValue ?? null,
    };
  }

  const averageScore = lowerIsBetterScore(personal?.average?.best, record?.average);
  const average: KinchEventScore | null =
    averageScore === null
      ? null
      : {
          ...empty,
          score: averageScore,
          basis: "average",
          personal: personal?.average?.best ?? null,
          record: record?.average ?? null,
        };

  if (mode === "average") return average ?? empty;

  const singleScore = lowerIsBetterScore(personal?.single?.best, record?.single);
  const single: KinchEventScore | null =
    singleScore === null
      ? null
      : {
          ...empty,
          score: singleScore,
          basis: "single",
          personal: personal?.single?.best ?? null,
          record: record?.single ?? null,
        };

  if (!single) return average ?? empty;
  if (!average) return single;
  return average.score > single.score ? average : single;
}

export function calculateKinch(
  personalRecords: Record<string, EventPersonalRecords>,
  records: RecordMap,
  eventIds: readonly string[],
): KinchResult {
  const events = eventIds.map((id) =>
    kinchEventScore(id, personalRecords[id], records[id]),
  );
  const sum = events.reduce((total, e) => total + e.score, 0);
  return {
    overall: events.length > 0 ? sum / events.length : 0,
    events,
    scoredEvents: events.filter((e) => e.score > 0).length,
  };
}

/** Display rounding: two decimals. */
export function formatKinch(score: number): string {
  return (Math.round(score * 100) / 100).toFixed(2);
}

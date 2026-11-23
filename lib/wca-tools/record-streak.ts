/**
 * Record streak, as implemented in cubingapp (spencerchubb/cubingapp,
 * tanstack/src/routes/record-streak.tsx): "Have they set or tied a personal
 * record in at least one event? If so, their streak continues."
 *
 *  - Competitions are ordered by start date (then end date, then id).
 *  - A competition is a record competition when any single or average in any
 *    event equals or beats the person's best before that competition. A first
 *    successful result in an event counts.
 *  - DNF, DNS and empty results never count.
 *  - The current streak is the run ending at the latest competition; the
 *    longest is the first run of maximal length.
 */

import { isSuccess } from "./result-format";
import type { RankType, ToolCompetition, ToolResult } from "./types";

export interface StreakRecord {
  eventId: string;
  type: RankType;
  value: number;
  /** Equal to the previous best rather than better. */
  tied: boolean;
  /** No previous successful result of this type in the event. */
  first: boolean;
}

export interface StreakCompetition {
  competition: ToolCompetition;
  records: StreakRecord[];
  isRecordCompetition: boolean;
  /** Length of the streak after this competition (0 if it broke). */
  streakAfter: number;
}

export interface StreakRun {
  length: number;
  /** First and last competition ids of the run, null when length is 0. */
  fromId: string | null;
  toId: string | null;
}

export interface RecordStreakResult {
  timeline: StreakCompetition[];
  current: StreakRun;
  longest: StreakRun;
  /** Result competition ids that had no matching competition (no date). */
  unmatchedCompetitionIds: string[];
}

function byDate(a: ToolCompetition, b: ToolCompetition): number {
  return (
    a.startDate.localeCompare(b.startDate) ||
    a.endDate.localeCompare(b.endDate) ||
    a.id.localeCompare(b.id)
  );
}

export function calculateRecordStreak(
  competitions: readonly ToolCompetition[],
  results: readonly ToolResult[],
): RecordStreakResult {
  const resultsByCompetition = new Map<string, ToolResult[]>();
  for (const result of results) {
    const list = resultsByCompetition.get(result.competitionId);
    if (list) list.push(result);
    else resultsByCompetition.set(result.competitionId, [result]);
  }

  const known = new Set(competitions.map((c) => c.id));
  const unmatchedCompetitionIds = [...resultsByCompetition.keys()].filter(
    (id) => !known.has(id),
  );

  const ordered = competitions
    .filter((c) => resultsByCompetition.has(c.id))
    .sort(byDate);

  const bests = new Map<string, number>();
  const timeline: StreakCompetition[] = [];
  let run = 0;
  let runStart: string | null = null;
  let longest: StreakRun = { length: 0, fromId: null, toId: null };

  for (const competition of ordered) {
    // Best result per event and type at this competition. Comparing the best
    // of the competition to the best before it is the same as replaying the
    // rounds in order, because a later round can only tie or improve.
    const compBests = new Map<string, number>();
    for (const result of resultsByCompetition.get(competition.id) ?? []) {
      for (const type of ["single", "average"] as const) {
        const value = type === "single" ? result.best : result.average;
        if (!isSuccess(value)) continue;
        const key = `${result.eventId}|${type}`;
        const prior = compBests.get(key);
        if (prior === undefined || value < prior) compBests.set(key, value);
      }
    }

    const records: StreakRecord[] = [];
    for (const [key, value] of compBests) {
      const [eventId, type] = key.split("|") as [string, RankType];
      const previous = bests.get(key);
      if (previous === undefined || value <= previous) {
        records.push({
          eventId,
          type,
          value,
          tied: previous !== undefined && value === previous,
          first: previous === undefined,
        });
      }
      if (previous === undefined || value < previous) bests.set(key, value);
    }

    const isRecordCompetition = records.length > 0;
    if (isRecordCompetition) {
      if (run === 0) runStart = competition.id;
      run += 1;
      if (run > longest.length) {
        longest = { length: run, fromId: runStart, toId: competition.id };
      }
    } else {
      run = 0;
      runStart = null;
    }

    timeline.push({ competition, records, isRecordCompetition, streakAfter: run });
  }

  const last = timeline.at(-1);
  const current: StreakRun =
    run > 0 && last
      ? { length: run, fromId: runStart, toId: last.competition.id }
      : { length: 0, fromId: null, toId: null };

  return { timeline, current, longest, unmatchedCompetitionIds };
}

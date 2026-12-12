/**
 * Calendar-day helpers for the trainer. Reviews are due by *local day*, so the
 * client describes its own day and the server schedules against it; no time
 * zone database is needed on either side.
 */

export const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/**
 * Scheduled reviews land a few hours into their day. Adding N * 24h to a local
 * midnight drifts by an hour across a DST change; the offset keeps the result
 * inside the intended day either way.
 */
const DUE_OFFSET_MS = 4 * HOUR_MS;

export interface TrainerDay {
  /** Local calendar date, YYYY-MM-DD. */
  key: string;
  /** Local midnight that starts the day (ms). */
  start: number;
  /** Local midnight that ends the day (ms, exclusive). */
  end: number;
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** The calendar day containing `date`, in the runtime's time zone. */
export function localDay(date: Date): TrainerDay {
  const y = date.getFullYear();
  const m = date.getMonth();
  const d = date.getDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    key: `${y}-${pad(m + 1)}-${pad(d)}`,
    start: new Date(y, m, d).getTime(),
    end: new Date(y, m, d + 1).getTime(),
  };
}

/** Whether a client-supplied day is well formed (a DST day is 23 or 25 hours). */
export function isValidDay(day: TrainerDay): boolean {
  const length = day.end - day.start;
  return (
    DAY_KEY.test(day.key) &&
    Number.isFinite(day.start) &&
    length >= 22 * HOUR_MS &&
    length <= 26 * HOUR_MS &&
    // The label must match the interval, wherever on Earth it is.
    Math.abs(Date.parse(`${day.key}T00:00:00Z`) - day.start) <= 15 * HOUR_MS
  );
}

/** Whether `now` falls in the given day, allowing for clock skew and a session that crosses midnight. */
export function isCurrentDay(day: TrainerDay, now: number): boolean {
  return now >= day.start - 2 * HOUR_MS && now <= day.end + 6 * HOUR_MS;
}

export function dueInDays(day: TrainerDay, days: number): number {
  return day.start + days * DAY_MS + DUE_OFFSET_MS;
}

export function shiftDayKey(key: string, days: number): string {
  return new Date(Date.parse(`${key}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

export interface Streak {
  current: number;
  longest: number;
  activeToday: boolean;
}

/** Streaks from the days with activity. Today not being done yet doesn't break one. */
export function computeStreak(activeKeys: Iterable<string>, todayKey: string): Streak {
  const active = new Set(activeKeys);
  const activeToday = active.has(todayKey);

  let current = 0;
  let cursor = activeToday ? todayKey : shiftDayKey(todayKey, -1);
  while (active.has(cursor)) {
    current++;
    cursor = shiftDayKey(cursor, -1);
  }

  let longest = 0;
  for (const key of active) {
    if (active.has(shiftDayKey(key, -1))) continue;
    let length = 1;
    let next = shiftDayKey(key, 1);
    while (active.has(next)) {
      length++;
      next = shiftDayKey(next, 1);
    }
    longest = Math.max(longest, length);
  }
  return { current, longest, activeToday };
}

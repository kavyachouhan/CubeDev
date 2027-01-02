/**
 * When a user's automated notifications are due, in their own time zone.
 * Pure, so every clock and daylight-saving case is unit tested.
 *
 * Each local day has up to two slots: the daily notification at the time the
 * user picked, and a streak alert in the evening. Someone who picked an
 * evening time gets the streak alert as part of the daily one, so the two
 * never land close together.
 */

import { shiftDayKey, type TrainerDay } from "../algorithms/day";

export type Slot = "daily" | "streak";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const STREAK_ALERT_MINUTES = 20 * 60;
/** From this time on, the daily notification carries the streak alert. */
const EVENING_MINUTES = 17 * 60;

/**
 * Least time between two automated notifications. The slots already keep them
 * apart; this holds when the user changes time zone or time in between.
 */
export const MIN_GAP_MS = 2.5 * HOUR_MS;

/** A slot missed by more than this (an outage) is skipped, not sent late. */
export const MAX_LATENESS_MS = 2 * HOUR_MS;

export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone || timeZone.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    // Intl throws a RangeError for a zone it doesn't know.
    return false;
  }
}

/** Minutes after midnight for "HH:MM", or null when malformed. */
export function parseTime(time: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

// Building a formatter is far slower than using one.
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** The zone's wall clock at `timestamp`, as if it were a UTC time. */
function wallClock(timestamp: number, timeZone: string): number {
  const parts: Record<string, number> = {};
  for (const { type, value } of formatterFor(timeZone).formatToParts(timestamp)) {
    parts[type] = Number(value);
  }
  return Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
}

function offsetAt(timestamp: number, timeZone: string): number {
  return wallClock(timestamp, timeZone) - Math.floor(timestamp / 1000) * 1000;
}

/** Local calendar date, YYYY-MM-DD. */
export function dayKeyAt(timestamp: number, timeZone: string): string {
  return new Date(wallClock(timestamp, timeZone)).toISOString().slice(0, 10);
}

/** 0 (Sunday) to 6, for a YYYY-MM-DD date. */
export function weekdayOf(dayKey: string): number {
  return new Date(`${dayKey}T00:00:00Z`).getUTCDay();
}

/**
 * The instant a local date and time happens. A time that occurs twice (clocks
 * going back) is the first one; a time that is skipped (clocks going forward)
 * moves on by the length of the gap.
 */
export function zonedTime(dayKey: string, minutes: number, timeZone: string): number {
  const wall = Date.parse(`${dayKey}T00:00:00Z`) + minutes * MINUTE_MS;
  const before = wall - offsetAt(wall - DAY_MS, timeZone);
  const after = wall - offsetAt(wall + DAY_MS, timeZone);
  const real = [before, after].filter((at) => wallClock(at, timeZone) === wall);
  return real.length > 0 ? Math.min(...real) : before;
}

/** The user's local day, in the form the trainer's due-date rules expect. */
export function dayIn(timestamp: number, timeZone: string): TrainerDay {
  const key = dayKeyAt(timestamp, timeZone);
  return {
    key,
    start: zonedTime(key, 0, timeZone),
    end: zonedTime(shiftDayKey(key, 1), 0, timeZone),
  };
}

export interface ScheduleSettings {
  time: string;
  timeZone: string;
  /** Any category that is part of the daily notification is on. */
  daily: boolean;
  streak: boolean;
}

/** Whether the daily notification is late enough to carry the streak alert. */
export function streakJoinsDaily(time: string): boolean {
  return (parseTime(time) ?? 0) >= EVENING_MINUTES;
}

/** The first slot after `after`, or null when everything is switched off. */
export function nextSlot(
  settings: ScheduleSettings,
  after: number,
): { at: number; slot: Slot } | null {
  const minutes = parseTime(settings.time);
  if (minutes === null) return null;

  const joined = streakJoinsDaily(settings.time);
  const slots: Array<{ slot: Slot; minutes: number }> = [];
  if (settings.daily || (settings.streak && joined)) slots.push({ slot: "daily", minutes });
  if (settings.streak && !joined) {
    slots.push({ slot: "streak", minutes: STREAK_ALERT_MINUTES });
  }
  if (slots.length === 0) return null;

  const today = dayKeyAt(after, settings.timeZone);
  // Two days ahead covers a zone that skips a whole date (Samoa, 2011).
  for (const shift of [0, 1, 2]) {
    const key = shiftDayKey(today, shift);
    const upcoming = slots
      .map(({ slot, minutes: m }) => ({ slot, at: zonedTime(key, m, settings.timeZone) }))
      .filter(({ at }) => at > after)
      .sort((a, b) => a.at - b.at);
    if (upcoming.length > 0) return upcoming[0];
  }
  return null;
}

/**
 * When a reminder stops being worth delivering: a phone that was off shows
 * nothing rather than last night's reminder.
 */
export function reminderExpiry(now: number, day: TrainerDay): number {
  return Math.max(now + 30 * MINUTE_MS, Math.min(day.end, now + 4 * HOUR_MS));
}

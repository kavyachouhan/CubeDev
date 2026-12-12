import { computeStreak, shiftDayKey } from "./algorithms/day";

/*
 * The calendar behind every activity heatmap. Days are calendar dates
 * (YYYY-MM-DD) from start to finish: turning them into timestamps and back is
 * what shifts activity by a day in time zones ahead of UTC.
 */

export const ACTIVITY_PERIODS = {
  "3 months": 90,
  "6 months": 180,
  "1 year": 365,
} as const;
export type ActivityPeriod = keyof typeof ACTIVITY_PERIODS;

export interface ActivityPoint {
  /** Calendar date, YYYY-MM-DD. */
  date: string;
  count: number;
}

export interface ActivityDay extends ActivityPoint {
  /** 0 (none) to 5 (busiest), by percentile of the active days shown. */
  level: number;
}

export interface ActivityGrid {
  /** Sunday-first weeks; null where the period hasn't started or is still to come. */
  weeks: Array<{ key: string; monthStart: boolean; days: Array<ActivityDay | null> }>;
  total: number;
  activeDays: number;
  periodDays: number;
  averagePerDay: number;
  currentStreak: number;
  longestStreak: number;
}

const weekdayOf = (key: string) => new Date(`${key}T00:00:00Z`).getUTCDay();

function levelOf(count: number, sorted: number[]): number {
  if (count === 0) return 0;
  const percentile = (p: number) =>
    sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;
  if (count >= percentile(95)) return 5;
  if (count >= percentile(80)) return 4;
  if (count >= percentile(60)) return 3;
  if (count >= percentile(40)) return 2;
  return 1;
}

export function buildActivityGrid(
  points: ActivityPoint[],
  today: string,
  period: ActivityPeriod,
): ActivityGrid {
  const periodDays = ACTIVITY_PERIODS[period];
  const firstDay = shiftDayKey(today, 1 - periodDays);
  const counts = new Map<string, number>();
  for (const { date, count } of points) {
    if (count > 0 && date >= firstDay && date <= today) {
      counts.set(date, (counts.get(date) ?? 0) + count);
    }
  }
  const sorted = [...counts.values()].sort((a, b) => a - b);

  const weeks: ActivityGrid["weeks"] = [];
  for (
    let sunday = shiftDayKey(firstDay, -weekdayOf(firstDay));
    sunday <= today;
    sunday = shiftDayKey(sunday, 7)
  ) {
    weeks.push({
      key: sunday,
      monthStart: Number(sunday.slice(8)) <= 7,
      days: Array.from({ length: 7 }, (_, weekday) => {
        const date = shiftDayKey(sunday, weekday);
        if (date < firstDay || date > today) return null;
        const count = counts.get(date) ?? 0;
        return { date, count, level: levelOf(count, sorted) };
      }),
    });
  }

  const total = sorted.reduce((sum, count) => sum + count, 0);
  const streak = computeStreak(counts.keys(), today);
  return {
    weeks,
    total,
    activeDays: counts.size,
    periodDays,
    averagePerDay: total / periodDays,
    currentStreak: streak.current,
    longestStreak: streak.longest,
  };
}

/** Formats a calendar date without moving it into another time zone. */
export function formatActivityDate(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    ...options,
    timeZone: "UTC",
  });
}

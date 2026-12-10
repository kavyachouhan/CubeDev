/**
 * "WCA age": time since a competitor's first WCA competition, measured from
 * that competition's start date. Ages are whole years by calendar date.
 * A first competition on 29 February has its anniversary on 28 February in
 * non-leap years.
 */

export interface IsoDate {
  year: number;
  month: number;
  day: number;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseIsoDate(value: string): IsoDate | null {
  const match = ISO_DATE.exec(value);
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function toIsoDate({ year, month, day }: IsoDate): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Today's date in the viewer's own time zone, as YYYY-MM-DD. */
export function localIsoDate(now: Date = new Date()): string {
  return toIsoDate({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  });
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function anniversaryIn(year: number, origin: IsoDate): IsoDate {
  if (origin.month === 2 && origin.day === 29 && !isLeapYear(year)) {
    return { year, month: 2, day: 28 };
  }
  return { year, month: origin.month, day: origin.day };
}

function compare(a: IsoDate, b: IsoDate): number {
  return a.year - b.year || a.month - b.month || a.day - b.day;
}

function dayNumber({ year, month, day }: IsoDate): number {
  return Math.round(Date.UTC(year, month - 1, day) / 86_400_000);
}

export interface WcaAge {
  years: number;
  /** Whether today is the anniversary of the first competition. */
  isAnniversary: boolean;
  nextAnniversary: string;
  /** Turning this many years on the next anniversary. */
  nextYears: number;
  daysUntilNext: number;
  daysSinceFirst: number;
}

/** Null if either date is invalid or the first competition is in the future. */
export function calculateWcaAge(firstCompetition: string, today: string): WcaAge | null {
  const origin = parseIsoDate(firstCompetition);
  const now = parseIsoDate(today);
  if (!origin || !now || compare(now, origin) < 0) return null;

  const thisYear = anniversaryIn(now.year, origin);
  const beforeThisYear = compare(now, thisYear) < 0;
  const years = now.year - origin.year - (beforeThisYear ? 1 : 0);
  // The first competition day itself is not an anniversary.
  const isAnniversary = compare(now, thisYear) === 0 && years > 0;
  const next =
    beforeThisYear || isAnniversary ? thisYear : anniversaryIn(now.year + 1, origin);

  return {
    years,
    isAnniversary,
    nextAnniversary: toIsoDate(next),
    nextYears: next.year - origin.year,
    daysUntilNext: dayNumber(next) - dayNumber(now),
    daysSinceFirst: dayNumber(now) - dayNumber(origin),
  };
}

const DISPLAY_DATE = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** "18 Jul 2009" for an ISO date; the input unchanged if it isn't one. */
export function formatDisplayDate(iso: string): string {
  const date = parseIsoDate(iso);
  if (!date) return iso;
  return DISPLAY_DATE.format(new Date(Date.UTC(date.year, date.month - 1, date.day)));
}

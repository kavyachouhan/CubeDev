import { describe, expect, it } from "vitest";
import { buildActivityGrid, formatActivityDate } from "@/lib/activity-grid";

const TODAY = "2026-12-11"; // A Friday.

describe("buildActivityGrid", () => {
  it("puts activity on its own date and weekday, in any time zone", () => {
    const grid = buildActivityGrid([{ date: TODAY, count: 2 }], TODAY, "1 year");
    const last = grid.weeks[grid.weeks.length - 1];
    expect(last.days[5]).toEqual({ date: TODAY, count: 2, level: 5 });
    expect(last.days[6]).toBeNull();
    expect(formatActivityDate(TODAY, { weekday: "long", day: "numeric" })).toBe("11 Friday");
  });

  it.each([
    ["3 months", 90],
    ["6 months", 180],
    ["1 year", 365],
  ] as const)("covers exactly %s", (period, length) => {
    const grid = buildActivityGrid([], TODAY, period);
    const dates = grid.weeks.flatMap((w) => w.days).filter((d) => d !== null);
    expect(dates).toHaveLength(length);
    expect(new Set(dates.map((d) => d.date)).size).toBe(length);
    expect(grid.weeks.every((w) => w.days.length === 7)).toBe(true);
  });

  it("totals the period, merges repeated dates and ignores the rest", () => {
    const grid = buildActivityGrid(
      [
        { date: TODAY, count: 1 },
        { date: TODAY, count: 2 },
        { date: "2026-12-10", count: 4 },
        { date: "2026-12-09", count: 0 },
        { date: "2026-12-12", count: 50 },
        { date: "2025-01-01", count: 50 },
      ],
      TODAY,
      "3 months",
    );
    expect(grid).toMatchObject({ total: 7, activeDays: 2, currentStreak: 2, longestStreak: 2 });
    expect(grid.averagePerDay).toBeCloseTo(7 / 90);
  });

  it("ranks busier days higher", () => {
    const points = Array.from({ length: 20 }, (_, i) => ({
      date: `2026-11-${String(i + 1).padStart(2, "0")}`,
      count: i + 1,
    }));
    const days = buildActivityGrid(points, TODAY, "3 months")
      .weeks.flatMap((w) => w.days)
      .filter((d) => d !== null && d.count > 0);
    const levels = days.map((d) => d?.level ?? 0);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
    expect(new Set(levels)).toEqual(new Set([1, 2, 3, 4, 5]));
  });
});

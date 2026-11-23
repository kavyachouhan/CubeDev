import { describe, expect, it } from "vitest";
import { calculateRecordStreak } from "@/lib/wca-tools/record-streak";
import type { ToolCompetition, ToolResult } from "@/lib/wca-tools/types";

const comp = (id: string, startDate: string, endDate = startDate): ToolCompetition => ({
  id,
  name: `${id} Open`,
  startDate,
  endDate,
  city: null,
  countryIso2: null,
});

const result = (
  competitionId: string,
  eventId: string,
  best: number,
  average = 0,
): ToolResult => ({ competitionId, eventId, best, average });

describe("calculateRecordStreak", () => {
  // Deliberately out of order: the calculation sorts by date.
  const competitions = [
    comp("D", "2020-04-01"),
    comp("A", "2020-01-01"),
    comp("C", "2020-03-01"),
    comp("B", "2020-02-01"),
  ];
  const results = [
    result("A", "333", 1500, 1700),
    result("B", "333", 1500, 1800), // ties the single
    result("C", "333", 1600, 1750), // no record
    result("D", "222", 500), // first 2x2 result
  ];

  it("counts set or tied records, in date order", () => {
    const streak = calculateRecordStreak(competitions, results);
    expect(streak.timeline.map((t) => [t.competition.id, t.streakAfter])).toEqual([
      ["A", 1],
      ["B", 2],
      ["C", 0],
      ["D", 1],
    ]);
    expect(streak.timeline[1].records).toEqual([
      { eventId: "333", type: "single", value: 1500, tied: true, first: false },
    ]);
  });

  it("reports current and longest streaks", () => {
    const streak = calculateRecordStreak(competitions, results);
    expect(streak.current).toEqual({ length: 1, fromId: "D", toId: "D" });
    expect(streak.longest).toEqual({ length: 2, fromId: "A", toId: "B" });
  });

  it("never counts DNF or DNS", () => {
    const streak = calculateRecordStreak(
      [comp("A", "2020-01-01"), comp("B", "2020-02-01")],
      [result("A", "333", 1500), result("B", "333", -1, -1), result("B", "444", -2)],
    );
    expect(streak.timeline[1].isRecordCompetition).toBe(false);
    expect(streak.current.length).toBe(0);
  });

  it("compares a competition's best with the best before it", () => {
    // Round 1 sets 14.00, round 2 is 14.50: still one record competition.
    const streak = calculateRecordStreak(
      [comp("A", "2020-01-01"), comp("B", "2020-02-01")],
      [result("A", "333", 1500), result("B", "333", 1400), result("B", "333", 1450)],
    );
    expect(streak.timeline[1].records).toEqual([
      { eventId: "333", type: "single", value: 1400, tied: false, first: false },
    ]);
  });

  it("orders same-day competitions by end date, then id", () => {
    const streak = calculateRecordStreak(
      [comp("Z", "2020-01-01", "2020-01-02"), comp("Y", "2020-01-01", "2020-01-03"), comp("X", "2020-01-01", "2020-01-02")],
      [result("X", "333", 1000), result("Y", "333", 1000), result("Z", "333", 1000)],
    );
    expect(streak.timeline.map((t) => t.competition.id)).toEqual(["X", "Z", "Y"]);
  });

  it("skips competitions without results and reports results without a competition", () => {
    const streak = calculateRecordStreak(
      [comp("A", "2020-01-01"), comp("Upcoming", "2030-01-01")],
      [result("A", "333", 1500), result("Missing", "333", 1400)],
    );
    expect(streak.timeline.map((t) => t.competition.id)).toEqual(["A"]);
    expect(streak.unmatchedCompetitionIds).toEqual(["Missing"]);
  });

  it("handles no results", () => {
    const streak = calculateRecordStreak([], []);
    expect(streak.timeline).toEqual([]);
    expect(streak.current.length).toBe(0);
    expect(streak.longest.length).toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import { toolEventIds, kinchMode } from "@/lib/wca-tools/events";
import {
  calculateKinch,
  formatKinch,
  kinchEventScore,
  multiKinchValue,
} from "@/lib/wca-tools/kinch";
import type { EventPersonalRecords } from "@/lib/wca-tools/types";

const ranks = { world: 1, continent: 1, country: 1 };
const pb = (single?: number, average?: number): EventPersonalRecords => ({
  ...(single ? { single: { best: single, ranks } } : {}),
  ...(average ? { average: { best: average, ranks } } : {}),
});

// 63/65 in 58:23 (61 points): the 333mbf world record value from the WCA API.
const MBLD_RECORD = 380_350_302;
// 10/10 in 50:00 (10 points).
const MBLD_PERSONAL = 890_300_000;

describe("event modes", () => {
  it("matches KinchRanks", () => {
    expect(kinchMode("333")).toBe("average");
    expect(kinchMode("333bf")).toBe("best-of");
    expect(kinchMode("444bf")).toBe("best-of");
    expect(kinchMode("555bf")).toBe("best-of");
    expect(kinchMode("333fm")).toBe("best-of");
    expect(kinchMode("333mbf")).toBe("multi");
  });
});

describe("kinchEventScore", () => {
  it("uses the average for average events", () => {
    const score = kinchEventScore("333", pb(500, 800), { single: 300, average: 400 });
    expect(score.score).toBe(50);
    expect(score.basis).toBe("average");
  });
  it("scores 0 for an average event without an average", () => {
    expect(kinchEventScore("333", pb(500), { single: 300, average: 400 }).score).toBe(0);
  });
  it("takes the better of single and average for blind and FMC", () => {
    // single 1500/2000 = 75, average 2000/4000 = 50
    const bld = kinchEventScore("333bf", pb(2000, 4000), { single: 1500, average: 2000 });
    expect(bld.score).toBe(75);
    expect(bld.basis).toBe("single");
    // FMC: single 16/32 = 50, average 2000/2500 = 80
    const fm = kinchEventScore("333fm", pb(32, 2500), { single: 16, average: 2000 });
    expect(fm.score).toBe(80);
    expect(fm.basis).toBe("average");
  });
  it("uses the single when there is no average in a best-of event", () => {
    expect(kinchEventScore("444bf", pb(10_000), { single: 5000, average: 6000 }).score).toBe(50);
  });
  it("scores Multi-Blind on points plus the proportion of the hour left", () => {
    expect(multiKinchValue(MBLD_RECORD)).toBeCloseTo(61 + (1 - 3503 / 3600), 10);
    expect(multiKinchValue(MBLD_PERSONAL)).toBeCloseTo(10 + 1 / 6, 10);
    const score = kinchEventScore("333mbf", pb(MBLD_PERSONAL), { single: MBLD_RECORD });
    expect(score.score).toBeCloseTo(((10 + 1 / 6) / (61 + 97 / 3600)) * 100, 8);
  });
  it("counts an unknown Multi-Blind time as zero seconds", () => {
    // 10/10, time unknown (99999)
    expect(multiKinchValue(899_999_900)).toBe(11);
  });
  it("caps scores at 100 and gives 100 when the scope has no record", () => {
    expect(kinchEventScore("333", pb(undefined, 390), { average: 400 }).score).toBe(100);
    expect(kinchEventScore("333", pb(undefined, 500), undefined).score).toBe(100);
  });
  it("scores 0 with no result", () => {
    expect(kinchEventScore("333mbf", undefined, { single: MBLD_RECORD }).score).toBe(0);
  });
});

describe("calculateKinch", () => {
  it("averages over every event, missing events counting 0", () => {
    const result = calculateKinch(
      { "333": pb(500, 800), "222": pb(100, 200) },
      { "333": { average: 400 }, "222": { average: 100 }, "444": { average: 2000 } },
      ["333", "222", "444", "555"],
    );
    // (50 + 50 + 0 + 0) / 4
    expect(result.overall).toBe(25);
    expect(result.scoredEvents).toBe(2);
    expect(result.events).toHaveLength(4);
  });
  it("formats to two decimals", () => {
    expect(formatKinch(33.33333)).toBe("33.33");
    expect(formatKinch(0)).toBe("0.00");
  });
});

describe("event set", () => {
  it("is today's official events, with FTO from 2 January 2027", () => {
    const before = toolEventIds(new Date("2027-01-01T12:00:00Z"));
    const after = toolEventIds(new Date("2027-01-02T12:00:00Z"));
    expect(before).toHaveLength(17);
    expect(before).not.toContain("fto");
    expect(after).toContain("fto");
    expect(after).toHaveLength(18);
  });
});

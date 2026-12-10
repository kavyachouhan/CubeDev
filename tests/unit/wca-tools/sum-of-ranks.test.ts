import { describe, expect, it } from "vitest";
import { calculateSumOfRanks, sorEventIds } from "@/lib/wca-tools/sum-of-ranks";
import type { EventPersonalRecords } from "@/lib/wca-tools/types";

const records: Record<string, EventPersonalRecords> = {
  "333": {
    single: { best: 700, ranks: { world: 5000, continent: 900, country: 40 } },
    average: { best: 900, ranks: { world: 6000, continent: 1000, country: 50 } },
  },
  "333mbf": {
    single: { best: 890_300_000, ranks: { world: 3000, continent: 500, country: 9 } },
  },
};

describe("sorEventIds", () => {
  it("drops Multi-Blind from average rankings", () => {
    expect(sorEventIds(["333", "333mbf"], "single")).toEqual(["333", "333mbf"]);
    expect(sorEventIds(["333", "333mbf"], "average")).toEqual(["333"]);
  });
});

describe("calculateSumOfRanks", () => {
  it("adds ranks and penalizes unranked events by the ranked count", () => {
    const result = calculateSumOfRanks({
      personalRecords: records,
      type: "single",
      scope: "world",
      eventIds: ["333", "222", "333mbf"],
      totals: { "333": 290_000, "222": 250_000, "333mbf": 8000 },
    });
    expect(result.total).toBe(5000 + 250_000 + 3000);
    expect(result.rankedEvents).toBe(2);
    expect(result.rows.find((r) => r.eventId === "222")?.contribution).toBe(250_000);
  });

  it("uses the scope's ranks", () => {
    const result = calculateSumOfRanks({
      personalRecords: records,
      type: "average",
      scope: "country",
      eventIds: ["333", "222", "333mbf"],
      totals: { "333": 1000, "222": 800 },
    });
    expect(result.rows.map((r) => r.eventId)).toEqual(["333", "222"]);
    expect(result.total).toBe(50 + 800);
  });

  it("counts an event nobody is ranked in as 0", () => {
    const result = calculateSumOfRanks({
      personalRecords: {},
      type: "average",
      scope: "country",
      eventIds: ["555bf"],
      totals: { "555bf": 0 },
    });
    expect(result.total).toBe(0);
  });

  it("returns a partial sum when penalties are unknown", () => {
    const result = calculateSumOfRanks({
      personalRecords: records,
      type: "single",
      scope: "world",
      eventIds: ["333", "222", "444"],
      totals: { "444": 100_000 },
    });
    expect(result.total).toBeNull();
    expect(result.partialTotal).toBe(5000 + 100_000);
    expect(result.unknownEvents).toEqual(["222"]);
  });

  it("needs no totals when every event is ranked", () => {
    const result = calculateSumOfRanks({
      personalRecords: records,
      type: "average",
      scope: "world",
      eventIds: ["333"],
      totals: null,
    });
    expect(result.total).toBe(6000);
  });
});

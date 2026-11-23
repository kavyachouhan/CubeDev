import { describe, expect, it } from "vitest";
import {
  normalizeCompetitions,
  normalizePerson,
  normalizeRankTotal,
  normalizeRecords,
  normalizeResults,
} from "@/lib/wca-tools/normalize";
import {
  competitionsFixture,
  personFixture,
  recordsFixture,
  resultsFixture,
} from "../../fixtures/wca-tools";

describe("normalizePerson", () => {
  it("keeps only the fields the tools use", () => {
    const person = normalizePerson(personFixture);
    expect(person).toEqual({
      wcaId: "2009ZEMD01",
      name: "Feliks Zemdegs",
      country: { id: "Australia", name: "Australia", iso2: "AU", continentId: "_Oceania" },
      competitionCount: 179,
      personalRecords: {
        "333": {
          single: { best: 416, ranks: { world: 100, continent: 3, country: 3 } },
          average: { best: 521, ranks: { world: 20, continent: 1, country: 1 } },
        },
        "333mbf": {
          single: { best: 860_350_302, ranks: { world: 500, continent: 20, country: 10 } },
        },
      },
    });
    expect(JSON.stringify(person)).not.toContain("delegate_status");
  });

  it("drops malformed personal records", () => {
    const person = normalizePerson({
      ...personFixture,
      personal_records: {
        "333": { single: { best: -1 } },
        "<script>": { single: { best: 100 } },
        "222": "nope",
      },
    });
    expect(person?.personalRecords).toEqual({});
  });

  it("rejects payloads without the essentials", () => {
    expect(normalizePerson(null)).toBeNull();
    expect(normalizePerson({ person: { wca_id: "bad", name: "x" } })).toBeNull();
    expect(normalizePerson({ person: { ...personFixture.person, country: null } })).toBeNull();
  });
});

describe("normalizeRecords", () => {
  it("reads world, continental and national records", () => {
    const records = normalizeRecords(recordsFixture);
    expect(records?.world["333"]).toEqual({ single: 251, average: 351 });
    expect(records?.world["333mbf"]).toEqual({ single: 380_350_302 });
    expect(records?.continental._Oceania["333"]).toEqual({ single: 381, average: 472 });
    expect(records?.national["Cote d_Ivoire"]["333"]).toEqual({ single: 1500, average: 1800 });
  });
  it("rejects a payload with no world records", () => {
    expect(normalizeRecords({ world_records: {} })).toBeNull();
    expect(normalizeRecords([])).toBeNull();
  });
});

describe("normalizeCompetitions", () => {
  it("keeps valid competitions with dates", () => {
    const comps = normalizeCompetitions(competitionsFixture);
    expect(comps).toEqual([
      {
        id: "NewZealandChamps2009",
        name: "New Zealand Championships 2009",
        startDate: "2009-07-18",
        endDate: "2009-07-18",
        city: "Auckland",
        countryIso2: "NZ",
      },
    ]);
  });
  it("rejects a non-array", () => {
    expect(normalizeCompetitions({})).toBeNull();
  });
});

describe("normalizeResults", () => {
  it("trims results to what the tools need", () => {
    expect(normalizeResults(resultsFixture)).toEqual([
      { competitionId: "NewZealandChamps2009", eventId: "333", best: 1005, average: 1258 },
      { competitionId: "NewZealandChamps2009", eventId: "333bf", best: -1, average: 0 },
    ]);
  });
});

describe("normalizeRankTotal", () => {
  it("reads the total", () => {
    expect(normalizeRankTotal({ pagination: { page: 1 }, total: 291_765, items: [] })).toBe(291_765);
    expect(normalizeRankTotal({ total: -3 })).toBeNull();
    expect(normalizeRankTotal({})).toBeNull();
  });
});

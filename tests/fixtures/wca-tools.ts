/**
 * Upstream payloads shaped like the real WCA API v0 responses (verified
 * November 2026), trimmed to a few entries. Values are illustrative.
 */

export const personFixture = {
  person: {
    name: "Feliks Zemdegs",
    gender: "m",
    url: "https://www.worldcubeassociation.org/persons/2009ZEMD01",
    country: { id: "Australia", name: "Australia", continent_id: "_Oceania", iso2: "AU" },
    delegate_status: null,
    wca_id: "2009ZEMD01",
    country_iso2: "AU",
    id: "1",
  },
  competition_count: 179,
  personal_records: {
    "333": {
      single: { id: 1, person_id: "2009ZEMD01", event_id: "333", best: 416, world_rank: 100, continent_rank: 3, country_rank: 3 },
      average: { id: 2, person_id: "2009ZEMD01", event_id: "333", best: 521, world_rank: 20, continent_rank: 1, country_rank: 1 },
    },
    "333mbf": {
      single: { id: 3, person_id: "2009ZEMD01", event_id: "333mbf", best: 860_350_302, world_rank: 500, continent_rank: 20, country_rank: 10 },
    },
  },
  medals: { gold: 1, silver: 0, bronze: 0, total: 1 },
  records: { national: 0, continental: 0, world: 0, total: 0 },
  total_solves: 1000,
};

export const recordsFixture = {
  world_records: {
    "333": { single: 251, average: 351 },
    "333mbf": { single: 380_350_302 },
  },
  continental_records: {
    _Oceania: { "333": { single: 381, average: 472 } },
  },
  national_records: {
    Australia: { "333": { single: 381, average: 472 } },
    "Cote d_Ivoire": { "333": { single: 1500, average: 1800 } },
  },
};

export const competitionsFixture = [
  {
    id: "NewZealandChamps2009",
    name: "New Zealand Championships 2009",
    start_date: "2009-07-18",
    end_date: "2009-07-18",
    city: "Auckland",
    country_iso2: "NZ",
    delegates: [{ name: "x", email: "hidden@example.com" }],
  },
  { id: "NoDate2010", name: "No Date", start_date: null },
  "garbage",
];

export const resultsFixture = [
  {
    id: 1,
    round_id: 1,
    pos: 1,
    best: 1005,
    average: 1258,
    name: "Feliks Zemdegs",
    country_iso2: "AU",
    competition_id: "NewZealandChamps2009",
    event_id: "333",
    round_type_id: "f",
    format_id: "a",
    wca_id: "2009ZEMD01",
    attempts: [1005, 1258, 1484, 1381, 1500],
    best_index: 0,
    worst_index: 4,
  },
  {
    id: 2,
    best: -1,
    average: null,
    competition_id: "NewZealandChamps2009",
    event_id: "333bf",
    attempts: [-1, -1, -1],
  },
  { competition_id: "Bad", event_id: "333" },
];

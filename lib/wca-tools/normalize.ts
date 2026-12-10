/**
 * Turns upstream JSON (WCA API v0, unofficial WCA REST API) into the WCA
 * tools' domain types. Everything upstream is treated as untrusted: unknown
 * fields are dropped, malformed entries are skipped, and a payload without
 * its essential fields is rejected (null).
 */

import type {
  EventPersonalRecords,
  PersonalBest,
  RecordMap,
  RecordPair,
  RecordsTable,
  ToolCompetition,
  ToolResult,
  WcaPerson,
} from "./types";

type Json = Record<string, unknown>;

const EVENT_ID = /^[a-z0-9]{2,10}$/;
const WCA_ID = /^\d{4}[A-Z]{4}\d{2}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_NAME = 200;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown, max = MAX_NAME): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= max
    ? value
    : null;
}

function int(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) ? value : null;
}

function positiveInt(value: unknown): number | null {
  const n = int(value);
  return n !== null && n > 0 ? n : null;
}

function personalBest(raw: unknown): PersonalBest | undefined {
  if (!isObject(raw)) return undefined;
  const best = positiveInt(raw.best);
  if (best === null) return undefined;
  return {
    best,
    ranks: {
      world: positiveInt(raw.world_rank),
      continent: positiveInt(raw.continent_rank),
      country: positiveInt(raw.country_rank),
    },
  };
}

export function normalizePerson(raw: unknown): WcaPerson | null {
  if (!isObject(raw) || !isObject(raw.person)) return null;
  const person = raw.person;
  const wcaId = str(person.wca_id);
  const name = str(person.name);
  const country = isObject(person.country) ? person.country : null;
  if (!wcaId || !WCA_ID.test(wcaId) || !name || !country) return null;

  const countryId = str(country.id);
  const countryName = str(country.name);
  const continentId = str(country.continent_id);
  const iso2 = str(country.iso2, 2) ?? str(person.country_iso2, 2);
  if (!countryId || !countryName || !continentId || !iso2) return null;

  const personalRecords: Record<string, EventPersonalRecords> = {};
  if (isObject(raw.personal_records)) {
    for (const [eventId, entry] of Object.entries(raw.personal_records)) {
      if (!EVENT_ID.test(eventId) || !isObject(entry)) continue;
      const single = personalBest(entry.single);
      const average = personalBest(entry.average);
      if (!single && !average) continue;
      personalRecords[eventId] = {
        ...(single ? { single } : {}),
        ...(average ? { average } : {}),
      };
    }
  }

  return {
    wcaId,
    name,
    country: { id: countryId, name: countryName, iso2, continentId },
    competitionCount: int(raw.competition_count) ?? 0,
    personalRecords,
  };
}

function recordMap(raw: unknown): RecordMap {
  const map: RecordMap = {};
  if (!isObject(raw)) return map;
  for (const [eventId, entry] of Object.entries(raw)) {
    if (!EVENT_ID.test(eventId) || !isObject(entry)) continue;
    const single = positiveInt(entry.single);
    const average = positiveInt(entry.average);
    if (single === null && average === null) continue;
    const pair: RecordPair = {};
    if (single !== null) pair.single = single;
    if (average !== null) pair.average = average;
    map[eventId] = pair;
  }
  return map;
}

function regionMaps(raw: unknown): Record<string, RecordMap> {
  const out: Record<string, RecordMap> = {};
  if (!isObject(raw)) return out;
  for (const [region, entry] of Object.entries(raw)) {
    if (region.length === 0 || region.length > MAX_NAME) continue;
    out[region] = recordMap(entry);
  }
  return out;
}

export function normalizeRecords(raw: unknown): RecordsTable | null {
  if (!isObject(raw) || !isObject(raw.world_records)) return null;
  const world = recordMap(raw.world_records);
  if (Object.keys(world).length === 0) return null;
  return {
    world,
    continental: regionMaps(raw.continental_records),
    national: regionMaps(raw.national_records),
  };
}

export function normalizeCompetitions(raw: unknown): ToolCompetition[] | null {
  if (!Array.isArray(raw)) return null;
  const out: ToolCompetition[] = [];
  for (const entry of raw) {
    if (!isObject(entry)) continue;
    const id = str(entry.id, 100);
    const name = str(entry.name);
    const startDate = str(entry.start_date, 10);
    const endDate = str(entry.end_date, 10) ?? startDate;
    if (!id || !name || !startDate || !ISO_DATE.test(startDate)) continue;
    out.push({
      id,
      name,
      startDate,
      endDate: endDate && ISO_DATE.test(endDate) ? endDate : startDate,
      city: str(entry.city),
      countryIso2: str(entry.country_iso2, 2),
    });
  }
  return out;
}

export function normalizeResults(raw: unknown): ToolResult[] | null {
  if (!Array.isArray(raw)) return null;
  const out: ToolResult[] = [];
  for (const entry of raw) {
    if (!isObject(entry)) continue;
    const competitionId = str(entry.competition_id, 100);
    const eventId = str(entry.event_id, 10);
    const best = int(entry.best);
    const average = int(entry.average);
    if (!competitionId || !eventId || !EVENT_ID.test(eventId) || best === null) {
      continue;
    }
    out.push({ competitionId, eventId, best, average: average ?? 0 });
  }
  return out;
}

/** The `total` field of an unofficial WCA REST API rank file. */
export function normalizeRankTotal(raw: unknown): number | null {
  if (!isObject(raw)) return null;
  const total = int(raw.total);
  return total !== null && total >= 0 ? total : null;
}

import type {
  PersonalBest,
  RecordMap,
  RecordsTable,
  ScopeKind,
  WcaPerson,
} from "./types";

/**
 * WCA continent ids mapped to the directory slugs of the unofficial WCA REST
 * API (robiningelbrecht/wca-rest-api, `rank/<slug>/…`).
 */
export const CONTINENTS = {
  _Africa: { slug: "africa", name: "Africa" },
  _Asia: { slug: "asia", name: "Asia" },
  _Europe: { slug: "europe", name: "Europe" },
  "_North America": { slug: "north-america", name: "North America" },
  _Oceania: { slug: "oceania", name: "Oceania" },
  "_South America": { slug: "south-america", name: "South America" },
} as const satisfies Record<string, { slug: string; name: string }>;

export type ContinentId = keyof typeof CONTINENTS;

export const CONTINENT_SLUGS: readonly string[] = Object.values(CONTINENTS).map(
  (c) => c.slug,
);

const ISO2 = /^[A-Z]{2}$/;

export function isScopeKind(value: unknown): value is ScopeKind {
  return value === "world" || value === "continent" || value === "country";
}

export function continentInfo(
  continentId: string,
): { slug: string; name: string } | null {
  return (CONTINENTS as Record<string, { slug: string; name: string }>)[
    continentId
  ] ?? null;
}

/** Human label for a scope from a person's point of view. */
export function scopeLabel(person: WcaPerson, kind: ScopeKind): string {
  if (kind === "world") return "World";
  if (kind === "continent") {
    return continentInfo(person.country.continentId)?.name ?? "Continent";
  }
  return person.country.name;
}

/**
 * The scope key used by the rank-totals endpoint: "world",
 * "continent:<slug>" or "country:<ISO2>". Null when the person's region is
 * unknown to the dataset.
 */
export function scopeKeyFor(person: WcaPerson, kind: ScopeKind): string | null {
  if (kind === "world") return "world";
  if (kind === "continent") {
    const info = continentInfo(person.country.continentId);
    return info ? `continent:${info.slug}` : null;
  }
  return ISO2.test(person.country.iso2) ? `country:${person.country.iso2}` : null;
}

export interface ParsedScopeKey {
  key: string;
  /** Path segment in the unofficial WCA REST API's `rank/` tree. */
  datasetPath: string;
}

/** Validates a scope key from untrusted input. */
export function parseScopeKey(raw: string | null): ParsedScopeKey | null {
  if (!raw) return null;
  if (raw === "world") return { key: raw, datasetPath: "world" };
  const [kind, value, ...rest] = raw.split(":");
  if (rest.length > 0 || !value) return null;
  if (kind === "continent" && CONTINENT_SLUGS.includes(value)) {
    return { key: raw, datasetPath: value };
  }
  if (kind === "country" && ISO2.test(value)) {
    return { key: raw, datasetPath: value };
  }
  return null;
}

/** The records that apply to a person in a scope. Empty when unknown. */
export function recordsForScope(
  records: RecordsTable,
  person: WcaPerson,
  kind: ScopeKind,
): RecordMap {
  if (kind === "world") return records.world;
  if (kind === "continent") {
    return records.continental[person.country.continentId] ?? {};
  }
  return records.national[person.country.id] ?? {};
}

export function rankFor(
  pb: PersonalBest | undefined,
  kind: ScopeKind,
): number | null {
  return pb?.ranks[kind] ?? null;
}

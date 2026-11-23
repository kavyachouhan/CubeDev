/**
 * Domain types shared by the WCA Tools server routes, client fetchers and
 * calculation modules. Every value is in WCA export encoding (see
 * docs/WcaTools.md): centiseconds for times, raw moves for an FMC single,
 * moves × 100 for an FMC mean, and the `0DDTTTTTMM` integer for Multi-Blind.
 */

export type ScopeKind = "world" | "continent" | "country";
export type RankType = "single" | "average";

export interface RankSet {
  world: number | null;
  continent: number | null;
  country: number | null;
}

export interface PersonalBest {
  /** Best result in WCA encoding. Always > 0. */
  best: number;
  ranks: RankSet;
}

export interface EventPersonalRecords {
  single?: PersonalBest;
  average?: PersonalBest;
}

export interface WcaCountry {
  /** WCA country id, e.g. "Australia" or "Cote d_Ivoire". */
  id: string;
  name: string;
  /** ISO 3166-1 alpha-2, e.g. "AU". */
  iso2: string;
  /** WCA continent id, e.g. "_Oceania". */
  continentId: string;
}

export interface WcaPerson {
  wcaId: string;
  name: string;
  country: WcaCountry;
  competitionCount: number;
  /** Keyed by WCA event id. */
  personalRecords: Record<string, EventPersonalRecords>;
}

export interface RecordPair {
  single?: number;
  average?: number;
}

/** Keyed by WCA event id. */
export type RecordMap = Record<string, RecordPair>;

export interface RecordsTable {
  world: RecordMap;
  /** Keyed by WCA continent id, e.g. "_Europe". */
  continental: Record<string, RecordMap>;
  /** Keyed by WCA country id, e.g. "Cote d_Ivoire". */
  national: Record<string, RecordMap>;
}

export interface ToolCompetition {
  id: string;
  name: string;
  /** ISO date, YYYY-MM-DD. */
  startDate: string;
  endDate: string;
  city: string | null;
  countryIso2: string | null;
}

export interface ToolResult {
  competitionId: string;
  eventId: string;
  /** Best single (WCA encoding; ≤ 0 means DNF, DNS or no result). */
  best: number;
  /** Average or mean (WCA encoding; ≤ 0 means DNF, DNS or no result). */
  average: number;
}

export interface RankTotals {
  /** Scope key, e.g. "world", "continent:europe", "country:AU". */
  scope: string;
  type: RankType;
  /**
   * Ranked-person count per event. An event that has no ranking file in this
   * scope (nobody ranked) is 0. Events whose count could not be fetched are
   * absent and listed in `missing`.
   */
  totals: Record<string, number>;
  missing: string[];
  fetchedAt: string;
}

/** Error codes shared by the BFF responses and the client fetchers. */
export type ToolErrorCode =
  | "invalid_input"
  | "not_found"
  | "rate_limited"
  | "upstream_error"
  | "network_error";

import { wcaEndpoints } from "@/lib/config";
import { logger } from "@/lib/logger";
import { toolEventIds } from "../events";
import { hasRanking } from "../events";
import {
  normalizeCompetitions,
  normalizePerson,
  normalizeRankTotal,
  normalizeRecords,
  normalizeResults,
} from "../normalize";
import type { ParsedScopeKey } from "../scope";
import type {
  RankTotals,
  RankType,
  RecordsTable,
  ToolCompetition,
  ToolErrorCode,
  ToolResult,
  WcaPerson,
} from "../types";
import { TtlCache } from "./ttl-cache";
import { fetchUpstreamJson, mapWithConcurrency, UpstreamError } from "./upstream";

/**
 * Data access for the WCA tools BFF. Fetches from upstream, validates and
 * trims the payload, and caches the normalized result in process.
 */

export class ToolError extends Error {
  constructor(
    readonly status: number,
    readonly code: ToolErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ToolError";
  }
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const TTL = {
  person: HOUR,
  records: HOUR,
  competitions: 6 * HOUR,
  results: HOUR,
  rankTotals: 24 * HOUR,
  /** Short TTL for a rank-totals response with missing events. */
  rankTotalsPartial: 5 * MINUTE,
} as const;

/** Base of the unofficial WCA REST API rank files. */
export const RANK_DATASET_BASE =
  "https://raw.githubusercontent.com/robiningelbrecht/wca-rest-api/v1/rank";

const cache = new TtlCache<unknown>(500);

/** For tests. */
export function clearToolCache(): void {
  cache.clear();
}

async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key) as T | undefined;
  if (hit !== undefined) return hit;
  const value = await load();
  cache.set(key, value, ttlMs);
  return value;
}

async function loadWca<T>(
  path: string,
  normalize: (raw: unknown) => T | null,
  what: string,
): Promise<T> {
  let response;
  try {
    response = await fetchUpstreamJson(`${wcaEndpoints.apiBaseUrl}/${path}`);
  } catch (error) {
    logger.error("wca_tools_upstream_failed", {
      path,
      error: error instanceof UpstreamError ? error.message : "unknown",
    });
    throw new ToolError(502, "upstream_error", "The WCA website couldn't be reached.");
  }
  if (response.status === 404) {
    throw new ToolError(404, "not_found", `No ${what} was found.`);
  }
  if (response.status !== 200) {
    logger.warn("wca_tools_upstream_status", { path, status: response.status });
    throw new ToolError(502, "upstream_error", "The WCA website returned an error.");
  }
  const value = normalize(response.data);
  if (value === null) {
    logger.error("wca_tools_upstream_malformed", { path });
    throw new ToolError(502, "upstream_error", "The WCA website returned unexpected data.");
  }
  return value;
}

export function getPerson(wcaId: string): Promise<WcaPerson> {
  return cached(`person:${wcaId}`, TTL.person, () =>
    loadWca(`persons/${wcaId}`, normalizePerson, "WCA profile with that ID"),
  );
}

export function getRecords(): Promise<RecordsTable> {
  return cached("records", TTL.records, () =>
    loadWca("records", normalizeRecords, "records"),
  );
}

export function getCompetitions(wcaId: string): Promise<ToolCompetition[]> {
  return cached(`competitions:${wcaId}`, TTL.competitions, () =>
    loadWca(
      `persons/${wcaId}/competitions`,
      normalizeCompetitions,
      "WCA profile with that ID",
    ),
  );
}

export function getResults(wcaId: string): Promise<ToolResult[]> {
  return cached(`results:${wcaId}`, TTL.results, () =>
    loadWca(`persons/${wcaId}/results`, normalizeResults, "WCA profile with that ID"),
  );
}

/** Ranked-person count for one event, or null when it couldn't be fetched. */
async function loadRankTotal(
  datasetPath: string,
  type: RankType,
  eventId: string,
): Promise<number | null> {
  const url = `${RANK_DATASET_BASE}/${datasetPath}/${type}/${eventId}.json`;
  try {
    const response = await fetchUpstreamJson(url);
    // No file means nobody is ranked in this event in this scope.
    if (response.status === 404) return 0;
    if (response.status !== 200) return null;
    return normalizeRankTotal(response.data);
  } catch {
    return null;
  }
}

export async function getRankTotals(
  scope: ParsedScopeKey,
  type: RankType,
  now: Date = new Date(),
): Promise<RankTotals> {
  const key = `rank-totals:${scope.key}:${type}`;
  const hit = cache.get(key) as RankTotals | undefined;
  if (hit) return hit;

  const eventIds = toolEventIds(now).filter((id) => hasRanking(id, type));
  const counts = await mapWithConcurrency(eventIds, 4, (eventId) =>
    loadRankTotal(scope.datasetPath, type, eventId),
  );

  const totals: Record<string, number> = {};
  const missing: string[] = [];
  eventIds.forEach((eventId, i) => {
    const count = counts[i];
    if (count === null) missing.push(eventId);
    else totals[eventId] = count;
  });

  if (missing.length === eventIds.length) {
    logger.error("wca_tools_rank_totals_failed", { scope: scope.key, type });
    throw new ToolError(
      502,
      "upstream_error",
      "Ranking counts are unavailable right now.",
    );
  }
  if (missing.length > 0) {
    logger.warn("wca_tools_rank_totals_partial", { scope: scope.key, type, missing });
  }

  const value: RankTotals = {
    scope: scope.key,
    type,
    totals,
    missing,
    fetchedAt: now.toISOString(),
  };
  cache.set(key, value, missing.length > 0 ? TTL.rankTotalsPartial : TTL.rankTotals);
  return value;
}

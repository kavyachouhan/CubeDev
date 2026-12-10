/**
 * Browser fetchers for the WCA tools BFF (/api/wca-tools). Errors come back
 * as ToolFetchError with a code the UI can explain. Small, stable payloads
 * (profiles, records, rank totals) are also kept in the localStorage TTL
 * cache so repeat lookups at a competition work on a flaky connection.
 */

import { getFromCache, saveToCache } from "@/lib/wca-cache";
import type {
  RankTotals,
  RankType,
  RecordsTable,
  ToolCompetition,
  ToolErrorCode,
  ToolResult,
  WcaPerson,
} from "./types";

export class ToolFetchError extends Error {
  constructor(
    readonly code: ToolErrorCode,
    message: string,
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = "ToolFetchError";
  }
}

const BASE = "/api/wca-tools";

const MINUTE = 60_000;
const CLIENT_TTL = {
  person: 30 * MINUTE,
  records: 60 * MINUTE,
  rankTotals: 12 * 60 * MINUTE,
} as const;

/** Responses kept in memory for this page session (large payloads). */
const memory = new Map<string, { value: unknown; expiresAt: number }>();
const MEMORY_TTL = 30 * MINUTE;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function errorFrom(response: Response): Promise<ToolFetchError> {
  const body: unknown = await response.json().catch(() => null);
  const error = isObject(body) && isObject(body.error) ? body.error : null;
  const message =
    error && typeof error.message === "string"
      ? error.message
      : "Something went wrong. Please try again.";
  if (response.status === 429) {
    const retry = Number(response.headers.get("Retry-After"));
    return new ToolFetchError(
      "rate_limited",
      message,
      Number.isFinite(retry) && retry > 0 ? retry : null,
    );
  }
  if (response.status === 404) return new ToolFetchError("not_found", message);
  if (response.status === 400) return new ToolFetchError("invalid_input", message);
  return new ToolFetchError("upstream_error", message);
}

async function getJson<T>(
  path: string,
  signal: AbortSignal | undefined,
  isValid: (data: unknown) => data is T,
  storage?: { key: string; ttlMs: number },
): Promise<T> {
  if (storage) {
    const hit = getFromCache<T>(storage.key);
    if (hit !== null && isValid(hit)) return hit;
  } else {
    const hit = memory.get(path);
    if (hit && hit.expiresAt > Date.now() && isValid(hit.value)) return hit.value;
  }

  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      headers: { Accept: "application/json" },
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ToolFetchError(
      "network_error",
      "You appear to be offline. Check your connection and try again.",
    );
  }
  if (!response.ok) throw await errorFrom(response);

  const data: unknown = await response.json().catch(() => null);
  if (!isValid(data)) {
    throw new ToolFetchError("upstream_error", "Received unexpected data. Please try again.");
  }
  if (storage) saveToCache(storage.key, data, storage.ttlMs);
  else memory.set(path, { value: data, expiresAt: Date.now() + MEMORY_TTL });
  return data;
}

const isPerson = (d: unknown): d is WcaPerson =>
  isObject(d) &&
  typeof d.wcaId === "string" &&
  typeof d.name === "string" &&
  isObject(d.country) &&
  isObject(d.personalRecords);

const isRecords = (d: unknown): d is RecordsTable =>
  isObject(d) && isObject(d.world) && isObject(d.continental) && isObject(d.national);

const isCompetitions = (d: unknown): d is ToolCompetition[] =>
  Array.isArray(d) && d.every((c) => isObject(c) && typeof c.startDate === "string");

const isResults = (d: unknown): d is ToolResult[] =>
  Array.isArray(d) && d.every((r) => isObject(r) && typeof r.competitionId === "string");

const isRankTotals = (d: unknown): d is RankTotals =>
  isObject(d) && isObject(d.totals) && Array.isArray(d.missing);

export const wcaToolsClient = {
  person(wcaId: string, signal?: AbortSignal): Promise<WcaPerson> {
    return getJson(`/person/${encodeURIComponent(wcaId)}`, signal, isPerson, {
      key: `tools_person_${wcaId}`,
      ttlMs: CLIENT_TTL.person,
    });
  },
  records(signal?: AbortSignal): Promise<RecordsTable> {
    return getJson("/records", signal, isRecords, {
      key: "tools_records",
      ttlMs: CLIENT_TTL.records,
    });
  },
  competitions(wcaId: string, signal?: AbortSignal): Promise<ToolCompetition[]> {
    return getJson(
      `/person/${encodeURIComponent(wcaId)}/competitions`,
      signal,
      isCompetitions,
    );
  },
  results(wcaId: string, signal?: AbortSignal): Promise<ToolResult[]> {
    return getJson(`/person/${encodeURIComponent(wcaId)}/results`, signal, isResults);
  },
  rankTotals(scopeKey: string, type: RankType, signal?: AbortSignal): Promise<RankTotals> {
    const query = new URLSearchParams({ scope: scopeKey, type }).toString();
    return getJson(`/rank-totals?${query}`, signal, isRankTotals, {
      key: `tools_rank_totals_${scopeKey}_${type}`,
      ttlMs: CLIENT_TTL.rankTotals,
    });
  },
};

/** A user-facing explanation of a fetch error. */
export function describeToolError(
  error: unknown,
  subject?: string,
): { title: string; description: string; retryable: boolean } {
  if (error instanceof ToolFetchError) {
    switch (error.code) {
      case "not_found":
        return {
          title: "Competitor not found",
          description: subject
            ? `There's no WCA profile with the ID ${subject}. Check the ID and try again.`
            : "There's no WCA profile with that ID. Check the ID and try again.",
          retryable: false,
        };
      case "rate_limited":
        return {
          title: "Too many lookups",
          description: error.retryAfterSeconds
            ? `Please wait ${error.retryAfterSeconds} seconds and try again.`
            : "Please wait a moment and try again.",
          retryable: true,
        };
      case "invalid_input":
        return { title: "Check your input", description: error.message, retryable: false };
      case "network_error":
        return { title: "You're offline", description: error.message, retryable: true };
      case "upstream_error":
        return { title: "WCA data unavailable", description: error.message, retryable: true };
    }
  }
  return {
    title: "Something went wrong",
    description: "We couldn't load this. Please try again.",
    retryable: true,
  };
}

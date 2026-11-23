import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import type { ToolErrorCode } from "../types";
import { ToolError } from "./service";

/**
 * Response helpers for the WCA tools BFF: one JSON error shape
 * (`{ error: { code, message } }`), per-IP rate limits and cache headers.
 */

export const RATE_LIMITS = {
  /** Person, results, competitions and records lookups. */
  lookup: { bucket: "wca-tools", max: 60, windowMs: 60_000 },
  /** Rank totals fan out to many upstream files, so they're limited harder. */
  rankTotals: { bucket: "wca-tools-totals", max: 20, windowMs: 60_000 },
} as const;

export function jsonError(
  status: number,
  code: ToolErrorCode,
  message: string,
  headers?: HeadersInit,
): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status, headers });
}

/** A 429 response when the caller is over the limit, otherwise null. */
export function enforceRateLimit(
  request: Request,
  limit: (typeof RATE_LIMITS)[keyof typeof RATE_LIMITS],
): NextResponse | null {
  const result = rateLimit(
    `${limit.bucket}:${clientKey(request)}`,
    limit.max,
    limit.windowMs,
  );
  if (result.ok) return null;
  return jsonError(
    429,
    "rate_limited",
    "Too many requests. Please wait a moment and try again.",
    { "Retry-After": String(result.retryAfterSeconds) },
  );
}

export function jsonOk(
  data: unknown,
  cache: { sMaxAge: number; staleWhileRevalidate: number },
): NextResponse {
  return NextResponse.json(data, {
    headers: {
      "Cache-Control": `public, s-maxage=${cache.sMaxAge}, stale-while-revalidate=${cache.staleWhileRevalidate}`,
    },
  });
}

export const CACHE = {
  hourly: { sMaxAge: 3600, staleWhileRevalidate: 3600 },
  daily: { sMaxAge: 86_400, staleWhileRevalidate: 3600 },
  /** Partial data: cache briefly so a recovery shows up soon. */
  brief: { sMaxAge: 300, staleWhileRevalidate: 60 },
} as const;

/** Maps a thrown error to a JSON error response. */
export function errorResponse(error: unknown, route: string): NextResponse {
  if (error instanceof ToolError) {
    return jsonError(error.status, error.code, error.message);
  }
  logger.error("wca_tools_unhandled", {
    route,
    error: error instanceof Error ? error.message : "unknown",
  });
  return jsonError(500, "upstream_error", "Something went wrong. Please try again.");
}

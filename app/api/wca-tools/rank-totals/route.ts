import type { NextRequest } from "next/server";
import { parseScopeKey } from "@/lib/wca-tools/scope";
import {
  CACHE,
  RATE_LIMITS,
  enforceRateLimit,
  errorResponse,
  jsonError,
  jsonOk,
} from "@/lib/wca-tools/server/respond";
import { getRankTotals } from "@/lib/wca-tools/server/service";

/**
 * Number of people ranked per official event in a scope, for Sum of Ranks
 * penalties. `scope` is "world", "continent:<slug>" or "country:<ISO2>";
 * `type` is "single" or "average". Public.
 */
export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, RATE_LIMITS.rankTotals);
  if (limited) return limited;

  const scope = parseScopeKey(request.nextUrl.searchParams.get("scope"));
  const type = request.nextUrl.searchParams.get("type");
  if (!scope) {
    return jsonError(
      400,
      "invalid_input",
      'scope must be "world", "continent:<name>" or "country:<ISO2>".',
    );
  }
  if (type !== "single" && type !== "average") {
    return jsonError(400, "invalid_input", 'type must be "single" or "average".');
  }

  try {
    const totals = await getRankTotals(scope, type);
    return jsonOk(totals, totals.missing.length > 0 ? CACHE.brief : CACHE.daily);
  } catch (error) {
    return errorResponse(error, "rank-totals");
  }
}

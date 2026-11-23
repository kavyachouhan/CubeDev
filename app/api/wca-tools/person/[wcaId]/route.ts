import type { NextRequest } from "next/server";
import { normalizeIdentifier, isWcaIdentifier } from "@/lib/identifier-utils";
import {
  CACHE,
  RATE_LIMITS,
  enforceRateLimit,
  errorResponse,
  jsonError,
  jsonOk,
} from "@/lib/wca-tools/server/respond";
import { getPerson } from "@/lib/wca-tools/server/service";

/** A competitor's profile and personal records with ranks. Public. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ wcaId: string }> },
) {
  const limited = enforceRateLimit(request, RATE_LIMITS.lookup);
  if (limited) return limited;

  const { wcaId } = await params;
  if (!isWcaIdentifier(wcaId)) {
    return jsonError(400, "invalid_input", "Enter a valid WCA ID, e.g. 2009ZEMD01.");
  }

  try {
    return jsonOk(await getPerson(normalizeIdentifier(wcaId)), CACHE.hourly);
  } catch (error) {
    return errorResponse(error, "person");
  }
}

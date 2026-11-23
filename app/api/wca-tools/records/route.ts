import type { NextRequest } from "next/server";
import {
  CACHE,
  RATE_LIMITS,
  enforceRateLimit,
  errorResponse,
  jsonOk,
} from "@/lib/wca-tools/server/respond";
import { getRecords } from "@/lib/wca-tools/server/service";

/** World, continental and national records. Public. */
export async function GET(request: NextRequest) {
  const limited = enforceRateLimit(request, RATE_LIMITS.lookup);
  if (limited) return limited;

  try {
    return jsonOk(await getRecords(), CACHE.hourly);
  } catch (error) {
    return errorResponse(error, "records");
  }
}

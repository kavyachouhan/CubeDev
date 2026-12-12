import { PRACTICE_MODES, type PracticeMode } from "./queue";

export interface PracticeRequest {
  mode: PracticeMode;
  /** Predefined set slug (revision). */
  setSlug?: string;
  customSetId?: string;
  caseIds?: string[];
  /** Review past the daily limit. */
  ignoreLimit?: boolean;
}

const PATH = "/cube-lab/algorithm-trainer/practice";

export function practiceHref(request: PracticeRequest): string {
  const params = new URLSearchParams({ mode: request.mode });
  if (request.setSlug) params.set("set", request.setSlug);
  if (request.customSetId) params.set("customSet", request.customSetId);
  if (request.caseIds?.length) params.set("cases", request.caseIds.join(","));
  if (request.ignoreLimit) params.set("all", "1");
  return `${PATH}?${params}`;
}

/**
 * Reads a practice URL. Push notifications and bookmarks from before the
 * current modes still resolve: no mode or `srs` is a review, `drill` becomes
 * weak practice, and `setId` was the custom set.
 */
export function parsePracticeParams(params: Pick<URLSearchParams, "get">): PracticeRequest {
  const raw = params.get("mode");
  const mode =
    PRACTICE_MODES.find((m) => m === raw) ?? (raw === "drill" ? "weak" : "due");
  return {
    mode,
    setSlug: params.get("set") ?? undefined,
    customSetId: params.get("customSet") ?? params.get("setId") ?? undefined,
    caseIds: params.get("cases")?.split(",").filter(Boolean),
    ignoreLimit: params.get("all") === "1" || undefined,
  };
}

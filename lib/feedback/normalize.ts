import type { AnswerValue, Answers } from "./types";

/*
 * Historical submissions (before the form platform) stored answers in fixed
 * columns: uiuxRating, featureRatings.{feature}, recommendScore, … Forms seeded
 * from those surveys carry a `legacyFieldMap` (fieldId -> dotted column path)
 * so old rows are read through the same field ids as new ones. Old rows are
 * never rewritten.
 */

export type LegacyFieldMap = Record<string, string>;

/** Top-level columns a legacy path may start with. */
export const LEGACY_COLUMNS = [
  "uiuxRating",
  "featureRatings",
  "mostUsefulFeature",
  "featureRequests",
  "recommendScore",
  "additionalComments",
  "customResponses",
] as const;

function readPath(row: Record<string, unknown>, path: string): unknown {
  let current: unknown = row;
  for (const part of path.split(".")) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function toAnswer(value: unknown): AnswerValue | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) return value.map((v) => String(v));
  // Nested objects (e.g. eventAverages) are flattened to readable text.
  try {
    return JSON.stringify(value);
  } catch {
    return undefined;
  }
}

/** Answers for a response row, keyed by field id, for new and legacy rows alike. */
export function normalizeAnswers(
  row: { answers?: Answers | null } & Record<string, unknown>,
  legacyFieldMap?: LegacyFieldMap,
): Answers {
  if (row.answers) return row.answers;
  if (!legacyFieldMap) return {};
  const out: Answers = {};
  for (const [fieldId, path] of Object.entries(legacyFieldMap)) {
    const value = toAnswer(readPath(row, path));
    if (value !== undefined) out[fieldId] = value;
  }
  return out;
}

/** Turns a legacy customResponses key ("whyInterested") into a field id. */
export function legacyKeyToFieldId(key: string): string {
  const cleaned = key.replace(/[^A-Za-z0-9_]/g, "_").replace(/^[^A-Za-z]+/, "");
  return (cleaned || "field").slice(0, 48);
}

/** "whyInterested" -> "Why interested". */
export function humanizeKey(key: string): string {
  const spaced = key
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .trim()
    .toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

import { numericBounds } from "./validation";
import { DAY_MS, type Answers, type FeedbackField } from "./types";

/*
 * Per-field aggregation, driven by field type so any admin-built form gets
 * analytics without code changes. Pure: the Convex query feeds it rows.
 */

export interface AnalyticsRow {
  answers: Answers;
  createdAt: number;
  signedIn: boolean;
}

export type FieldResult =
  | {
      kind: "numeric";
      fieldId: string;
      answered: number;
      average: number | null;
      min: number;
      max: number;
      /** count per value, index 0 = min */
      distribution: number[];
      /** Present for 0–10 or 1–10 scales. */
      nps?: { score: number; promoters: number; passives: number; detractors: number };
    }
  | {
      kind: "choice";
      fieldId: string;
      answered: number;
      counts: { value: string; label: string; count: number }[];
      /** Values in stored answers that are no longer options. */
      other: number;
    }
  | { kind: "boolean"; fieldId: string; answered: number; yes: number; no: number }
  | {
      kind: "text";
      fieldId: string;
      answered: number;
      samples: { text: string; createdAt: number }[];
    };

export interface FormAnalytics {
  total: number;
  signedIn: number;
  anonymous: number;
  /** Week start (ms, UTC Monday) -> responses. Oldest first. */
  weekly: { weekStart: number; count: number }[];
  fields: FieldResult[];
}

export const TEXT_SAMPLE_LIMIT = 20;

export function weekStart(ms: number): number {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - day * DAY_MS;
}

export function npsFromDistribution(
  values: number[],
): { score: number; promoters: number; passives: number; detractors: number } {
  let promoters = 0;
  let passives = 0;
  let detractors = 0;
  for (const v of values) {
    if (v >= 9) promoters++;
    else if (v >= 7) passives++;
    else detractors++;
  }
  const total = values.length;
  const score = total === 0 ? 0 : Math.round(((promoters - detractors) / total) * 100);
  return { score, promoters, passives, detractors };
}

function aggregateField(field: FeedbackField, rows: AnalyticsRow[]): FieldResult {
  const values = rows
    .map((r) => ({ value: r.answers[field.id], createdAt: r.createdAt }))
    .filter((x) => x.value !== undefined && x.value !== "");

  switch (field.type) {
    case "rating":
    case "scale": {
      const { min, max } = numericBounds(field);
      const nums = values.map((x) => x.value).filter((v): v is number => typeof v === "number");
      const distribution = Array.from({ length: max - min + 1 }, () => 0);
      for (const n of nums) if (n >= min && n <= max) distribution[n - min]++;
      const average = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
      const isNps = field.type === "scale" && max === 10 && min <= 1;
      return {
        kind: "numeric",
        fieldId: field.id,
        answered: nums.length,
        average: average === null ? null : Math.round(average * 100) / 100,
        min,
        max,
        distribution,
        ...(isNps ? { nps: npsFromDistribution(nums) } : {}),
      };
    }
    case "select":
    case "radio":
    case "checkbox": {
      const options = field.options ?? [];
      const counts = new Map(options.map((o) => [o.value, 0]));
      let other = 0;
      for (const { value } of values) {
        const picked = Array.isArray(value) ? value : [String(value)];
        for (const p of picked) {
          if (counts.has(p)) counts.set(p, (counts.get(p) ?? 0) + 1);
          else other++;
        }
      }
      return {
        kind: "choice",
        fieldId: field.id,
        answered: values.length,
        counts: options.map((o) => ({ value: o.value, label: o.label, count: counts.get(o.value) ?? 0 })),
        other,
      };
    }
    case "boolean": {
      const yes = values.filter((x) => x.value === true).length;
      const no = values.filter((x) => x.value === false).length;
      return { kind: "boolean", fieldId: field.id, answered: yes + no, yes, no };
    }
    case "short_text":
    case "long_text": {
      const samples = values
        .map((x) => ({ text: String(x.value), createdAt: x.createdAt }))
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, TEXT_SAMPLE_LIMIT);
      return { kind: "text", fieldId: field.id, answered: values.length, samples };
    }
  }
}

export function aggregateResponses(
  fields: FeedbackField[],
  rows: AnalyticsRow[],
): FormAnalytics {
  const weeks = new Map<number, number>();
  let signedIn = 0;
  for (const row of rows) {
    const w = weekStart(row.createdAt);
    weeks.set(w, (weeks.get(w) ?? 0) + 1);
    if (row.signedIn) signedIn++;
  }
  return {
    total: rows.length,
    signedIn,
    anonymous: rows.length - signedIn,
    weekly: [...weeks.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([weekStart, count]) => ({ weekStart, count })),
    fields: fields.map((f) => aggregateField(f, rows)),
  };
}

/** Formats an answer for tables and exports. */
export function formatAnswer(field: FeedbackField | undefined, value: unknown): string {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  const label = (v: string) => field?.options?.find((o) => o.value === v)?.label ?? v;
  if (Array.isArray(value)) return value.map((v) => label(String(v))).join(", ");
  if (typeof value === "string") return label(value);
  return String(value);
}

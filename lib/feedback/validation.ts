import { isValidRoutePattern } from "./routes";
import {
  CHOICE_TYPES,
  DEFAULT_TEXT_MAX,
  ENTRY_LABEL_MAX,
  FIELD_TYPES,
  MAX_FIELDS,
  MAX_OPTIONS,
  MAX_ROUTES,
  NUMERIC_TYPES,
  SHORT_TEXT_MAX,
  TEXT_TYPES,
  type AnswerValue,
  type Answers,
  type FeedbackField,
  type FeedbackFormConfig,
} from "./types";

/*
 * One validator for both sides: the client uses it for inline errors and the
 * admin editor, the server uses it as the authority before writing.
 */

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FIELD_ID_RE = /^[A-Za-z][A-Za-z0-9_]{0,47}$/;

export type ValidationErrors = Record<string, string>;

export function textLimit(field: FeedbackField): number {
  const cap = field.type === "short_text" ? SHORT_TEXT_MAX : DEFAULT_TEXT_MAX;
  return Math.min(field.maxLength ?? cap, cap);
}

/** Numeric bounds for rating/scale fields, with sensible defaults. */
export function numericBounds(field: FeedbackField): { min: number; max: number } {
  if (field.type === "rating") return { min: 1, max: field.max ?? 5 };
  return { min: field.min ?? 0, max: field.max ?? 10 };
}

/** Validates an admin-authored form. Keys are dotted paths for inline errors. */
export function validateFormConfig(form: FeedbackFormConfig): ValidationErrors {
  const errors: ValidationErrors = {};
  const req = (key: string, value: string | undefined, max: number) => {
    if (!value || !value.trim()) errors[key] = "Required";
    else if (value.length > max) errors[key] = `At most ${max} characters`;
  };

  if (!SLUG_RE.test(form.slug) || form.slug.length > 60) {
    errors.slug = "Use lowercase letters, numbers and hyphens (max 60)";
  }
  req("name", form.name, 120);
  req("title", form.title, 120);
  req("successMessage", form.successMessage, 500);
  if (form.description && form.description.length > 1000) {
    errors.description = "At most 1000 characters";
  }
  if (!Number.isInteger(form.priority) || form.priority < 0 || form.priority > 1000) {
    errors.priority = "Whole number from 0 to 1000";
  }

  if (form.fields.length === 0) errors.fields = "Add at least one field";
  if (form.fields.length > MAX_FIELDS) errors.fields = `At most ${MAX_FIELDS} fields`;

  const seen = new Set<string>();
  form.fields.forEach((field, i) => {
    const k = `fields.${i}`;
    if (!FIELD_ID_RE.test(field.id)) errors[`${k}.id`] = "Letters, digits and _ (start with a letter)";
    else if (seen.has(field.id)) errors[`${k}.id`] = "Field keys must be unique";
    seen.add(field.id);
    if (!(FIELD_TYPES as readonly string[]).includes(field.type)) errors[`${k}.type`] = "Unknown type";
    req(`${k}.label`, field.label, 300);
    if (field.helpText && field.helpText.length > 500) errors[`${k}.helpText`] = "At most 500 characters";
    if (field.placeholder && field.placeholder.length > 200) errors[`${k}.placeholder`] = "At most 200 characters";

    if (CHOICE_TYPES.includes(field.type)) {
      const options = field.options ?? [];
      if (options.length < 2) errors[`${k}.options`] = "Add at least two options";
      else if (options.length > MAX_OPTIONS) errors[`${k}.options`] = `At most ${MAX_OPTIONS} options`;
      const values = new Set<string>();
      options.forEach((o, j) => {
        if (!o.value.trim() || !o.label.trim()) errors[`${k}.options.${j}`] = "Options need a value and label";
        else if (values.has(o.value)) errors[`${k}.options.${j}`] = "Option values must be unique";
        values.add(o.value);
      });
    }
    if (field.type === "rating") {
      const max = field.max ?? 5;
      if (!Number.isInteger(max) || max < 3 || max > 10) errors[`${k}.max`] = "Stars must be 3 to 10";
    }
    if (field.type === "scale") {
      const { min, max } = numericBounds(field);
      if (!Number.isInteger(min) || !Number.isInteger(max)) errors[`${k}.max`] = "Whole numbers only";
      else if (min >= max) errors[`${k}.max`] = "Max must be greater than min";
      else if (max - min > 10) errors[`${k}.max`] = "At most 11 steps";
    }
    if (TEXT_TYPES.includes(field.type) && field.maxLength !== undefined) {
      if (!Number.isInteger(field.maxLength) || field.maxLength < 1) {
        errors[`${k}.maxLength`] = "Positive whole number";
      }
    }
  });

  const { includeRoutes, excludeRoutes, audience } = form.targeting;
  if (!["all", "signed_in", "signed_out"].includes(audience)) errors["targeting.audience"] = "Unknown audience";
  for (const [key, routes] of [
    ["targeting.includeRoutes", includeRoutes],
    ["targeting.excludeRoutes", excludeRoutes],
  ] as const) {
    if (routes.length > MAX_ROUTES) errors[key] = `At most ${MAX_ROUTES} routes`;
    const bad = routes.find((r) => !isValidRoutePattern(r));
    if (bad) errors[key] = `Invalid route "${bad}". Use *, /path or /path/*`;
  }

  const { startsAt, endsAt } = form.schedule;
  if (startsAt !== undefined && endsAt !== undefined && startsAt >= endsAt) {
    errors["schedule.endsAt"] = "End must be after start";
  }

  const d = form.display;
  const intIn = (key: string, v: number, min: number, max: number) => {
    if (!Number.isInteger(v) || v < min || v > max) errors[`display.${key}`] = `Whole number from ${min} to ${max}`;
  };
  if (!["prompt", "passive", "both"].includes(d.mode)) errors["display.mode"] = "Unknown mode";
  if (!["never_again", "cooldown"].includes(d.afterSubmit)) errors["display.afterSubmit"] = "Unknown option";
  intIn("delaySeconds", d.delaySeconds, 0, 3600);
  intIn("minPageViews", d.minPageViews, 0, 50);
  intIn("dismissCooldownDays", d.dismissCooldownDays, 1, 365);
  intIn("maxDismissals", d.maxDismissals, 1, 20);
  intIn("resubmitCooldownDays", d.resubmitCooldownDays, 1, 3650);
  if (d.entryLabel !== undefined && d.entryLabel.trim().length > ENTRY_LABEL_MAX) {
    errors["display.entryLabel"] = `At most ${ENTRY_LABEL_MAX} characters`;
  }
  if (d.mode !== "prompt" && d.placements && !Object.values(d.placements).some(Boolean)) {
    errors["display.placements"] = "Pick at least one place for the link, or use Auto prompt only";
  }

  return errors;
}

function isEmpty(value: AnswerValue | undefined): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

/** Validates one answer. Returns an error message or null. */
export function validateAnswer(
  field: FeedbackField,
  value: AnswerValue | undefined,
): string | null {
  if (isEmpty(value)) {
    // A required yes/no must be answered; `false` is an answer, not empty.
    return field.required ? "This question is required" : null;
  }
  const optionValues = new Set((field.options ?? []).map((o) => o.value));

  switch (field.type) {
    case "short_text":
    case "long_text": {
      if (typeof value !== "string") return "Expected text";
      const limit = textLimit(field);
      return value.length > limit ? `At most ${limit} characters` : null;
    }
    case "select":
    case "radio":
      if (typeof value !== "string") return "Pick one option";
      return optionValues.has(value) ? null : "Pick one of the listed options";
    case "checkbox":
      if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) return "Pick from the listed options";
      if (new Set(value).size !== value.length) return "Duplicate selection";
      return value.every((v) => optionValues.has(v)) ? null : "Pick from the listed options";
    case "boolean":
      return typeof value === "boolean" ? null : "Answer yes or no";
    case "rating":
    case "scale": {
      const { min, max } = numericBounds(field);
      if (typeof value !== "number" || !Number.isInteger(value)) return "Pick a number";
      return value < min || value > max ? `Pick a value from ${min} to ${max}` : null;
    }
  }
}

/**
 * Validates a full submission. Unknown keys are rejected so a client cannot
 * stuff arbitrary data into the response document.
 */
export function validateAnswers(
  fields: FeedbackField[],
  answers: Answers,
): ValidationErrors {
  const errors: ValidationErrors = {};
  const known = new Set(fields.map((f) => f.id));
  for (const key of Object.keys(answers)) {
    if (!known.has(key)) errors[key] = "Unknown question";
  }
  for (const field of fields) {
    const error = validateAnswer(field, answers[field.id]);
    if (error) errors[field.id] = error;
  }
  if (Object.keys(errors).length === 0 && fields.every((f) => isEmpty(answers[f.id]))) {
    errors._form = "Answer at least one question";
  }
  return errors;
}

/** Drops empty answers and trims text so storage stays clean. */
export function cleanAnswers(fields: FeedbackField[], answers: Answers): Answers {
  const out: Answers = {};
  for (const field of fields) {
    const value = answers[field.id];
    if (isEmpty(value)) continue;
    out[field.id] = typeof value === "string" ? value.trim() : (value as AnswerValue);
  }
  return out;
}

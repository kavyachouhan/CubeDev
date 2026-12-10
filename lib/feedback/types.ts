/*
 * Feedback platform: shared, framework-free types.
 *
 * A form is pure configuration stored in Convex (`feedbackForms`). The client
 * renders it, the server validates against it, and analytics aggregates by
 * field type, so adding a form never requires code changes. Adding a new
 * field *type* is the only change that touches code: extend FIELD_TYPES, the
 * validator in validation.ts, the renderer and the analytics aggregator.
 */

export const FIELD_TYPES = [
  "short_text",
  "long_text",
  "select",
  "radio",
  "checkbox",
  "boolean",
  "rating",
  "scale",
] as const;

export type FieldType = (typeof FIELD_TYPES)[number];

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  short_text: "Short text",
  long_text: "Long text",
  select: "Dropdown",
  radio: "Single choice",
  checkbox: "Multiple choice",
  boolean: "Yes / No",
  rating: "Star rating",
  scale: "Number scale",
};

/** Field types whose answers are picked from `options`. */
export const CHOICE_TYPES: readonly FieldType[] = ["select", "radio", "checkbox"];
/** Field types whose answers are numbers within `min..max`. */
export const NUMERIC_TYPES: readonly FieldType[] = ["rating", "scale"];
export const TEXT_TYPES: readonly FieldType[] = ["short_text", "long_text"];

export interface FieldOption {
  value: string;
  label: string;
}

export interface FeedbackField {
  /** Stable key used in stored answers; never reuse a removed id. */
  id: string;
  type: FieldType;
  label: string;
  helpText?: string;
  placeholder?: string;
  required: boolean;
  options?: FieldOption[];
  /** rating: 1..max stars (min is always 1). scale: min..max. */
  min?: number;
  max?: number;
  /** Labels under the ends of a scale ("Not likely" / "Very likely"). */
  minLabel?: string;
  maxLabel?: string;
  /** Text fields only. Defaults to DEFAULT_TEXT_MAX. */
  maxLength?: number;
}

export type Audience = "all" | "signed_in" | "signed_out";

export interface FormTargeting {
  audience: Audience;
  /** Route patterns: "*", exact "/about", or prefix "/cube-lab/*". Empty = everywhere. */
  includeRoutes: string[];
  excludeRoutes: string[];
}

export interface FormSchedule {
  startsAt?: number;
  endsAt?: number;
}

export type DisplayMode = "prompt" | "passive" | "both";

/** Where a form's "Send feedback" link can appear. */
export const PLACEMENTS = ["header", "sidebar", "userMenu", "footer"] as const;
export type FeedbackPlacement = (typeof PLACEMENTS)[number];
export type FormPlacements = Record<FeedbackPlacement, boolean>;

export const PLACEMENT_LABELS: Record<FeedbackPlacement, { label: string; description: string }> = {
  header: { label: "Site header", description: "A link in the public navigation bar and mobile menu." },
  sidebar: { label: "Cube Lab sidebar", description: "An item in the Cube Lab navigation." },
  userMenu: { label: "Account menus", description: "The account menu in the header and the Cube Lab sidebar." },
  footer: { label: "Footer", description: "A link in the site footer." },
};

/** Forms saved before placements existed keep the original entry points. */
export const DEFAULT_PLACEMENTS: FormPlacements = {
  header: false,
  sidebar: false,
  userMenu: true,
  footer: true,
};

export const DEFAULT_ENTRY_LABEL = "Send feedback";
export const ENTRY_LABEL_MAX = 40;
export type AfterSubmit = "never_again" | "cooldown";

export interface FormDisplay {
  /** prompt: auto card. passive: only from "Send feedback" entry points. */
  mode: DisplayMode;
  /** Seconds of *engaged* use (tab visible, user idle-able) before prompting. */
  delaySeconds: number;
  /** Page views in this browser session before prompting. */
  minPageViews: number;
  /** After "Maybe later", wait this many days before prompting again. */
  dismissCooldownDays: number;
  /** After this many dismissals the form is never auto-prompted again. */
  maxDismissals: number;
  afterSubmit: AfterSubmit;
  /** Used when afterSubmit is "cooldown". */
  resubmitCooldownDays: number;
  /** Where the on-request link appears (mode "passive" or "both"). */
  placements?: FormPlacements;
  /** Text of the on-request link. Defaults to DEFAULT_ENTRY_LABEL. */
  entryLabel?: string;
}

export type FormStatus = "draft" | "active" | "inactive";

export interface FeedbackFormConfig {
  slug: string;
  name: string;
  title: string;
  description?: string;
  successMessage: string;
  status: FormStatus;
  priority: number;
  fields: FeedbackField[];
  targeting: FormTargeting;
  schedule: FormSchedule;
  display: FormDisplay;
}

/** The subset of a form the public client receives. */
export interface PublicFeedbackForm
  extends Omit<FeedbackFormConfig, "name" | "status"> {
  _id: string;
  version: number;
  updatedAt: number;
}

export type AnswerValue = string | number | boolean | string[];
export type Answers = Record<string, AnswerValue>;

/** Per-user, per-form prompt history (server for signed-in, localStorage otherwise). */
export interface PromptState {
  dismissCount: number;
  lastDismissedAt?: number;
  lastShownAt?: number;
  submittedAt?: number;
}

export type FormLifecycle = "draft" | "scheduled" | "active" | "expired" | "inactive";

export const DEFAULT_TEXT_MAX = 2000;
export const SHORT_TEXT_MAX = 200;
export const MAX_FIELDS = 30;
export const MAX_OPTIONS = 25;
export const MAX_ROUTES = 50;

export const DEFAULT_DISPLAY: FormDisplay = {
  mode: "both",
  delaySeconds: 120,
  minPageViews: 2,
  dismissCooldownDays: 14,
  maxDismissals: 3,
  afterSubmit: "cooldown",
  resubmitCooldownDays: 90,
  placements: DEFAULT_PLACEMENTS,
  entryLabel: DEFAULT_ENTRY_LABEL,
};

export function resolvePlacements(display: Pick<FormDisplay, "placements">): FormPlacements {
  return { ...DEFAULT_PLACEMENTS, ...display.placements };
}

export function resolveEntryLabel(display: Pick<FormDisplay, "entryLabel">): string {
  return display.entryLabel?.trim() || DEFAULT_ENTRY_LABEL;
}

export const DEFAULT_TARGETING: FormTargeting = {
  audience: "all",
  includeRoutes: [],
  excludeRoutes: [],
};

export const DAY_MS = 24 * 60 * 60 * 1000;

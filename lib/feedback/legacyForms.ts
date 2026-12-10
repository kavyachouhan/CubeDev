import { humanizeKey, legacyKeyToFieldId, type LegacyFieldMap } from "./normalize";
import { DEFAULT_FOCUS_EXCLUDES } from "./routes";
import {
  DEFAULT_DISPLAY,
  type FeedbackField,
  type FeedbackFormConfig,
} from "./types";

/*
 * Form definitions equivalent to the hardcoded surveys that existed before
 * the form platform (components/feedback/surveyConfig.ts). The migration
 * seeds them once so historical responses keep a home and admins can edit
 * them like any other form from then on.
 */

export interface LegacyFormSeed extends FeedbackFormConfig {
  legacySurveyType: string;
  legacyFieldMap: LegacyFieldMap;
}

const FEATURES = {
  general: [
    ["timer", "Timer"],
    ["algorithmTrainer", "Algorithm Trainer"],
    ["challenges", "Challenge Rooms"],
    ["statistics", "Statistics"],
    ["competitions", "Competition Simulator"],
    ["coach", "Coach"],
  ],
  coach: [
    ["goalTracking", "Goal Tracking"],
    ["trainingPlan", "Training Plan"],
    ["progressAnalytics", "Progress Analytics"],
    ["journaling", "Practice Journal"],
  ],
  cubie: [
    ["chat", "Chat Experience"],
    ["accuracy", "Response Accuracy"],
    ["helpfulness", "Helpfulness"],
  ],
} as const;

function buildSurvey(
  type: keyof typeof FEATURES,
  opts: { title: string; successMessage: string; nps: boolean; status: "active" | "inactive"; includeRoutes: string[] },
): LegacyFormSeed {
  const features = FEATURES[type];
  const fields: FeedbackField[] = [
    {
      id: "uiux",
      type: "rating",
      label: "How would you rate the overall design and experience?",
      helpText: "Consider the visual design, ease of use, and overall feel.",
      required: false,
      max: 5,
    },
    ...features.map(([key, label]) => ({
      id: `feature_${key}`,
      type: "rating" as const,
      label: `How useful is ${label}?`,
      required: false,
      max: 5,
    })),
    {
      id: "mostUseful",
      type: "select",
      label: "Which feature do you find most useful?",
      placeholder: "Select a feature…",
      required: false,
      options: features.map(([value, label]) => ({ value, label })),
    },
    {
      id: "featureRequests",
      type: "long_text",
      label: "What features would you like to see?",
      placeholder: "Tell us about features you'd love to have…",
      required: false,
      maxLength: 500,
    },
  ];
  if (opts.nps) {
    fields.push({
      id: "recommend",
      type: "scale",
      label: "How likely are you to recommend CubeDev to a friend?",
      required: false,
      min: 1,
      max: 10,
      minLabel: "Not likely",
      maxLabel: "Very likely",
    });
  }
  fields.push({
    id: "comments",
    type: "long_text",
    label: "Anything else you'd like to share?",
    placeholder: "Share your thoughts…",
    required: false,
    maxLength: 1000,
  });

  const legacyFieldMap: LegacyFieldMap = {
    uiux: "uiuxRating",
    mostUseful: "mostUsefulFeature",
    featureRequests: "featureRequests",
    comments: "additionalComments",
    ...Object.fromEntries(features.map(([key]) => [`feature_${key}`, `featureRatings.${key}`])),
    ...(opts.nps ? { recommend: "recommendScore" } : {}),
  };

  return {
    slug: type,
    name: `${opts.title} (migrated)`,
    title: opts.title,
    description: "A few quick questions. Every answer is optional.",
    successMessage: opts.successMessage,
    status: opts.status,
    priority: 10,
    fields,
    targeting: {
      audience: "all",
      includeRoutes: opts.includeRoutes,
      // Never interrupt a solve or a live room, even if the form is widened later.
      excludeRoutes: [...DEFAULT_FOCUS_EXCLUDES],
    },
    schedule: {},
    display: { ...DEFAULT_DISPLAY, mode: "both", afterSubmit: "cooldown", resubmitCooldownDays: 90 },
    legacySurveyType: type,
    legacyFieldMap,
  };
}

export const LEGACY_FORM_SEEDS: LegacyFormSeed[] = [
  buildSurvey("general", {
    title: "Share your feedback",
    successMessage:
      "Your feedback helps us make CubeDev better for everyone. Thank you for taking the time.",
    nps: true,
    status: "active",
    includeRoutes: [],
  }),
  buildSurvey("coach", {
    title: "Coach feedback",
    successMessage: "Your feedback helps us improve the Coach feature.",
    nps: false,
    status: "inactive",
    includeRoutes: ["/cube-lab/coach/*"],
  }),
  buildSurvey("cubie", {
    title: "Cubie AI feedback",
    successMessage: "Your feedback helps us make Cubie more helpful for cubers.",
    nps: false,
    status: "inactive",
    includeRoutes: ["/cube-lab/cubie/*"],
  }),
];

/*
 * Surveys other than the three above (e.g. "coach-volunteer", or rows written
 * by the old admin "Create Form" button) get an inactive form derived from
 * the columns their rows actually use, so no historical row is orphaned.
 */

const STANDARD_COLUMNS: { path: string; field: Omit<FeedbackField, "id"> & { id: string } }[] = [
  { path: "uiuxRating", field: { id: "uiux", type: "rating", label: "Design & experience", required: false, max: 5 } },
  { path: "mostUsefulFeature", field: { id: "mostUseful", type: "short_text", label: "Most useful feature", required: false } },
  { path: "featureRequests", field: { id: "featureRequests", type: "long_text", label: "Feature requests", required: false } },
  { path: "recommendScore", field: { id: "recommend", type: "scale", label: "Likelihood to recommend", required: false, min: 1, max: 10 } },
  { path: "additionalComments", field: { id: "comments", type: "long_text", label: "Additional comments", required: false } },
];

export interface DerivedField {
  field: FeedbackField;
  path: string;
}

/** Fields (and their legacy paths) needed to display this row. */
export function deriveLegacyFields(row: Record<string, unknown>): DerivedField[] {
  const out: DerivedField[] = [];
  for (const { path, field } of STANDARD_COLUMNS) {
    const value = row[path];
    if (value !== undefined && value !== null && value !== "") out.push({ field: { ...field }, path });
  }
  const ratings = row.featureRatings;
  if (ratings && typeof ratings === "object") {
    for (const key of Object.keys(ratings)) {
      out.push({
        field: { id: `feature_${legacyKeyToFieldId(key)}`.slice(0, 48), type: "rating", label: humanizeKey(key), required: false, max: 5 },
        path: `featureRatings.${key}`,
      });
    }
  }
  const custom = row.customResponses;
  if (custom && typeof custom === "object" && !Array.isArray(custom)) {
    for (const key of Object.keys(custom)) {
      out.push({
        field: { id: `custom_${legacyKeyToFieldId(key)}`.slice(0, 48), type: "long_text", label: humanizeKey(key), required: false },
        path: `customResponses.${key}`,
      });
    }
  }
  return out;
}

/**
 * Adds any newly seen legacy fields to an existing form definition. Field ids
 * are de-duplicated; a path already mapped is never added twice.
 */
export function mergeLegacyFields(
  fields: FeedbackField[],
  map: LegacyFieldMap,
  derived: DerivedField[],
): { fields: FeedbackField[]; map: LegacyFieldMap; changed: boolean } {
  const nextFields = [...fields];
  const nextMap = { ...map };
  const mappedPaths = new Set(Object.values(nextMap));
  const ids = new Set(nextFields.map((f) => f.id));
  let changed = false;
  for (const { field, path } of derived) {
    if (mappedPaths.has(path)) continue;
    let id = field.id;
    for (let n = 2; ids.has(id); n++) id = `${field.id.slice(0, 44)}_${n}`;
    nextFields.push({ ...field, id });
    nextMap[id] = path;
    ids.add(id);
    mappedPaths.add(path);
    changed = true;
  }
  return { fields: nextFields, map: nextMap, changed };
}

/** Slug for a derived legacy form ("Coach Volunteer" -> "legacy-coach-volunteer"). */
export function legacySlug(surveyType: string): string {
  const base = surveyType
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `legacy-${base || "survey"}`.slice(0, 60).replace(/-+$/, "");
}

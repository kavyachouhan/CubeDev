import { afterEach, describe, expect, it } from "vitest";
import { validateAnswers, validateFormConfig, cleanAnswers } from "@/lib/feedback/validation";
import { aggregateResponses, formatAnswer, npsFromDistribution, weekStart, type AnalyticsRow } from "@/lib/feedback/analytics";
import { normalizeAnswers } from "@/lib/feedback/normalize";
import { deriveLegacyFields, legacySlug, mergeLegacyFields, LEGACY_FORM_SEEDS } from "@/lib/feedback/legacyForms";
import { csvCell, toCsv } from "@/lib/feedback/export";
import { applyLegacyState } from "@/lib/feedback/storage";
import {
  INTERACTION_GRACE_MS,
  __resetActivityForTests,
  isTypingTarget,
  isUserBusy,
  markInteraction,
  setActivity,
  subscribeActivity,
} from "@/lib/activity";
import { DEFAULT_DISPLAY, DEFAULT_TARGETING, type FeedbackField, type FeedbackFormConfig } from "@/lib/feedback/types";

const FIELDS: FeedbackField[] = [
  { id: "short", type: "short_text", label: "Short", required: true },
  { id: "long", type: "long_text", label: "Long", required: false, maxLength: 10 },
  { id: "pick", type: "select", label: "Pick", required: false, options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] },
  { id: "radio", type: "radio", label: "Radio", required: false, options: [{ value: "x", label: "X" }, { value: "y", label: "Y" }] },
  { id: "multi", type: "checkbox", label: "Multi", required: false, options: [{ value: "m1", label: "M1" }, { value: "m2", label: "M2" }] },
  { id: "yes", type: "boolean", label: "Yes?", required: false },
  { id: "stars", type: "rating", label: "Stars", required: false, max: 5 },
  { id: "nps", type: "scale", label: "NPS", required: false, min: 0, max: 10 },
];

function config(overrides: Partial<FeedbackFormConfig> = {}): FeedbackFormConfig {
  return {
    slug: "beta-survey",
    name: "Beta",
    title: "Beta survey",
    successMessage: "Thanks",
    status: "active",
    priority: 10,
    fields: FIELDS,
    targeting: DEFAULT_TARGETING,
    schedule: {},
    display: DEFAULT_DISPLAY,
    ...overrides,
  };
}

describe("validateFormConfig", () => {
  it("accepts a well-formed form and every seeded legacy form", () => {
    expect(validateFormConfig(config())).toEqual({});
    for (const seed of LEGACY_FORM_SEEDS) expect(validateFormConfig(seed)).toEqual({});
  });

  it("reports precise, keyed errors", () => {
    const errors = validateFormConfig(
      config({
        slug: "Bad Slug",
        fields: [
          { id: "dup", type: "short_text", label: "", required: false },
          { id: "dup", type: "select", label: "S", required: false, options: [{ value: "a", label: "A" }] },
          { id: "s", type: "scale", label: "Scale", required: false, min: 5, max: 5 },
          { id: "r", type: "rating", label: "Rating", required: false, max: 20 },
        ],
        targeting: { audience: "all", includeRoutes: ["no-slash"], excludeRoutes: [] },
        schedule: { startsAt: 10, endsAt: 5 },
        display: { ...DEFAULT_DISPLAY, delaySeconds: -1 },
      }),
    );
    expect(errors).toMatchObject({
      slug: expect.any(String),
      "fields.0.label": "Required",
      "fields.1.id": "Field keys must be unique",
      "fields.1.options": expect.stringMatching(/two options/),
      "fields.2.max": expect.any(String),
      "fields.3.max": expect.any(String),
      "targeting.includeRoutes": expect.stringMatching(/Invalid route/),
      "schedule.endsAt": expect.any(String),
      "display.delaySeconds": expect.any(String),
    });
  });

  it("validates the link label and requires a placement for on-request forms", () => {
    const none = { header: false, sidebar: false, userMenu: false, footer: false };
    expect(validateFormConfig(config({ display: { ...DEFAULT_DISPLAY, entryLabel: "x".repeat(41) } }))["display.entryLabel"]).toBeDefined();
    expect(validateFormConfig(config({ display: { ...DEFAULT_DISPLAY, mode: "passive", placements: none } }))["display.placements"]).toBeDefined();
    expect(validateFormConfig(config({ display: { ...DEFAULT_DISPLAY, mode: "prompt", placements: none } }))).toEqual({});
  });

  it("requires at least one field", () => {
    expect(validateFormConfig(config({ fields: [] })).fields).toBeDefined();
  });
});

describe("validateAnswers", () => {
  it("accepts valid answers for every field type", () => {
    const answers = { short: "hi", long: "ok", pick: "a", radio: "y", multi: ["m1", "m2"], yes: false, stars: 5, nps: 0 };
    expect(validateAnswers(FIELDS, answers)).toEqual({});
  });

  it("rejects bad values, unknown keys and missing required answers", () => {
    const errors = validateAnswers(FIELDS, {
      long: "this is way too long",
      pick: "zzz",
      multi: ["m1", "m1"],
      yes: "yes" as unknown as boolean,
      stars: 6,
      nps: 2.5,
      injected: "x",
    });
    expect(Object.keys(errors).sort()).toEqual(["injected", "long", "multi", "nps", "pick", "short", "stars", "yes"].sort());
  });

  it("treats false as an answer and empty strings as missing", () => {
    const required: FeedbackField[] = [{ id: "ok", type: "boolean", label: "OK", required: true }];
    expect(validateAnswers(required, { ok: false })).toEqual({});
    expect(validateAnswers([{ ...FIELDS[0] }], { short: "   " }).short).toBeDefined();
  });

  it("rejects a fully empty submission", () => {
    const optional = FIELDS.slice(1);
    expect(validateAnswers(optional, {})._form).toBeDefined();
  });

  it("cleans answers by trimming text and dropping empties", () => {
    expect(cleanAnswers(FIELDS, { short: "  hi  ", long: "", multi: [] })).toEqual({ short: "hi" });
  });
});

describe("analytics", () => {
  it("aggregates every field type", () => {
    const rows: AnalyticsRow[] = [
      { answers: { stars: 5, nps: 10, pick: "a", multi: ["m1", "m2"], yes: true, long: "great" }, createdAt: 3, signedIn: true },
      { answers: { stars: 3, nps: 6, pick: "a", multi: ["m1"], yes: false, long: "meh" }, createdAt: 2, signedIn: false },
      { answers: { stars: 4, nps: 8, pick: "removed" }, createdAt: 1, signedIn: false },
    ];
    const result = aggregateResponses(FIELDS, rows);
    expect(result).toMatchObject({ total: 3, signedIn: 1, anonymous: 2 });
    const byId = Object.fromEntries(result.fields.map((f) => [f.fieldId, f]));
    expect(byId.stars).toMatchObject({ kind: "numeric", answered: 3, average: 4, distribution: [0, 0, 1, 1, 1] });
    expect(byId.nps).toMatchObject({ kind: "numeric", nps: { score: 0, promoters: 1, passives: 1, detractors: 1 } });
    expect(byId.pick).toMatchObject({ kind: "choice", other: 1, counts: [{ value: "a", count: 2 }, { value: "b", count: 0 }] });
    expect(byId.multi).toMatchObject({ kind: "choice", counts: [{ value: "m1", count: 2 }, { value: "m2", count: 1 }] });
    expect(byId.yes).toMatchObject({ kind: "boolean", yes: 1, no: 1 });
    expect(byId.long).toMatchObject({ kind: "text", answered: 2, samples: [{ text: "great" }, { text: "meh" }] });
    expect(byId.short).toMatchObject({ kind: "text", answered: 0 });
  });

  it("computes NPS and week buckets", () => {
    expect(npsFromDistribution([10, 9, 9, 1]).score).toBe(50);
    expect(npsFromDistribution([]).score).toBe(0);
    const monday = Date.UTC(2026, 10, 23);
    expect(weekStart(Date.UTC(2026, 10, 29, 23))).toBe(monday);
    expect(weekStart(monday)).toBe(monday);
  });

  it("formats answers with option labels", () => {
    expect(formatAnswer(FIELDS[4], ["m1", "m2"])).toBe("M1, M2");
    expect(formatAnswer(FIELDS[5], false)).toBe("No");
    expect(formatAnswer(undefined, undefined)).toBe("");
  });
});

describe("legacy compatibility", () => {
  it("reads legacy columns through the seeded field map", () => {
    const general = LEGACY_FORM_SEEDS.find((s) => s.slug === "general")!;
    const row = {
      uiuxRating: 4,
      featureRatings: { timer: 5, coach: 2 },
      recommendScore: 9,
      additionalComments: "Love it",
      mostUsefulFeature: "timer",
    };
    expect(normalizeAnswers(row, general.legacyFieldMap)).toEqual({
      uiux: 4,
      feature_timer: 5,
      feature_coach: 2,
      recommend: 9,
      comments: "Love it",
      mostUseful: "timer",
    });
    // New rows use their own answers verbatim.
    expect(normalizeAnswers({ answers: { a: 1 }, uiuxRating: 2 }, general.legacyFieldMap)).toEqual({ a: 1 });
  });

  it("derives fields for unknown legacy surveys and merges without duplicates", () => {
    const row = { customResponses: { whyInterested: "help", eventAverages: { "333": "9.1" } }, uiuxRating: 3 };
    const derived = deriveLegacyFields(row);
    const first = mergeLegacyFields([], {}, derived);
    expect(first.fields.map((f) => f.id)).toEqual(["uiux", "custom_whyInterested", "custom_eventAverages"]);
    expect(normalizeAnswers(row, first.map)).toEqual({
      uiux: 3,
      custom_whyInterested: "help",
      custom_eventAverages: '{"333":"9.1"}',
    });
    const again = mergeLegacyFields(first.fields, first.map, derived);
    expect(again.changed).toBe(false);
    expect(legacySlug("Coach Volunteer!")).toBe("legacy-coach-volunteer");
  });

  it("moves pre-platform browser dismissals onto form ids", () => {
    const state = { forms: {}, legacyBySlug: { general: { dismissCount: 1, lastDismissedAt: 5 } } };
    const next = applyLegacyState(state, [{ _id: "f1", slug: "general" }]);
    expect(next.forms).toEqual({ f1: { dismissCount: 1, lastDismissedAt: 5 } });
    expect(next.legacyBySlug).toBeUndefined();
    expect(applyLegacyState(next, [{ _id: "f1", slug: "general" }])).toBe(next);
  });
});

describe("csv export", () => {
  it("quotes per RFC 4180 and neutralises formulas", () => {
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("line\nbreak")).toBe('"line\nbreak"');
    const csv = toCsv([FIELDS[0]], [
      { _id: "1", createdAt: 0, reviewStatus: "new", formVersion: 1, answers: { short: "a,b" } },
    ]);
    expect(csv.split("\r\n")[1]).toContain('"a,b"');
    expect(csv).toContain("Anonymous");
  });
});

describe("activity signal", () => {
  afterEach(() => __resetActivityForTests());

  it("is busy while any source is active and notifies subscribers", () => {
    let calls = 0;
    subscribeActivity(() => calls++);
    expect(isUserBusy({ now: 10 ** 9 })).toBe(false);
    setActivity("timer", true);
    setActivity("timer", true); // no duplicate notification
    expect(isUserBusy({ now: 10 ** 9 })).toBe(true);
    setActivity("timer", false);
    expect(isUserBusy({ now: 10 ** 9 })).toBe(false);
    expect(calls).toBe(2);
  });

  it("treats recent interaction, open overlays and typing as busy", () => {
    markInteraction(1000);
    expect(isUserBusy({ now: 1000 + INTERACTION_GRACE_MS - 1 })).toBe(true);
    expect(isUserBusy({ now: 1000 + INTERACTION_GRACE_MS })).toBe(false);
    expect(isUserBusy({ now: 10 ** 9, overlayOpen: true })).toBe(true);
    const input = { tagName: "INPUT", type: "text" } as unknown as Element;
    const checkbox = { tagName: "INPUT", type: "checkbox" } as unknown as Element;
    expect(isTypingTarget(input)).toBe(true);
    expect(isTypingTarget(checkbox)).toBe(false);
    expect(isUserBusy({ now: 10 ** 9, activeElement: input })).toBe(true);
  });
});

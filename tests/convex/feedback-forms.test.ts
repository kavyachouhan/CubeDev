import { describe, expect, it } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { asAdmin, asUser, makeConvex, seedPair, seedUser, type TestConvex } from "../setup/convex";
import { adminProfile } from "../fixtures/users";
import { DEFAULT_DISPLAY, type FeedbackFormConfig } from "../../lib/feedback/types";

function formConfig(overrides: Partial<FeedbackFormConfig> = {}): FeedbackFormConfig {
  return {
    slug: "beta",
    name: "Beta survey",
    title: "Tell us about the beta",
    successMessage: "Thanks!",
    status: "active",
    priority: 10,
    fields: [
      { id: "stars", type: "rating", label: "Overall", required: true, max: 5 },
      { id: "pick", type: "radio", label: "Pick", required: false, options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] },
      { id: "notes", type: "long_text", label: "Notes", required: false },
    ],
    targeting: { audience: "all", includeRoutes: [], excludeRoutes: [] },
    schedule: {},
    display: { ...DEFAULT_DISPLAY, afterSubmit: "cooldown", resubmitCooldownDays: 30 },
    ...overrides,
  };
}

async function setup() {
  const t = makeConvex();
  const adminId = await seedUser(t, adminProfile);
  const { userAId, userBId } = await seedPair(t);
  const admin = asAdmin(t, adminId);
  return { t, admin, adminId, userAId, userBId };
}

async function createForm(t: TestConvex, admin: ReturnType<typeof asAdmin>, overrides: Partial<FeedbackFormConfig> = {}) {
  return (await admin.mutation(api.feedbackForms.create, { config: formConfig(overrides) })) as Id<"feedbackForms">;
}

describe("feedback forms: authorization", () => {
  it("rejects non-admins on every admin function", async () => {
    const { t, admin, userAId } = await setup();
    const formId = await createForm(t, admin);
    const user = asUser(t, userAId, { email: "alice@example.com" });
    await expect(user.query(api.feedbackForms.list, {})).rejects.toThrow(/Not authorized/);
    await expect(user.mutation(api.feedbackForms.create, { config: formConfig({ slug: "x" }) })).rejects.toThrow(/Not authorized/);
    await expect(user.mutation(api.feedbackForms.setStatus, { formId, status: "inactive" })).rejects.toThrow(/Not authorized/);
    await expect(user.query(api.feedbackAnalytics.getOverview, {})).rejects.toThrow(/Not authorized/);
    await expect(t.query(api.feedbackAnalytics.getFormSummary, { formId })).rejects.toThrow(/Not authenticated/);
    await expect(user.query(api.feedbackResponses.getSurveyTypes, {})).rejects.toThrow(/Not authorized/);
  });

  it("validates config and slug uniqueness on the server", async () => {
    const { t, admin } = await setup();
    await createForm(t, admin);
    await expect(createForm(t, admin)).rejects.toThrow(/already exists/);
    await expect(createForm(t, admin, { slug: "other", fields: [] })).rejects.toThrow(/Invalid form/);
  });

  it("bumps the version only when fields change", async () => {
    const { t, admin } = await setup();
    const formId = await createForm(t, admin);
    const same = await admin.mutation(api.feedbackForms.update, { formId, config: formConfig({ title: "New title" }) });
    expect(same.version).toBe(1);
    const changed = await admin.mutation(api.feedbackForms.update, {
      formId,
      config: formConfig({ fields: [{ id: "only", type: "short_text", label: "Only", required: true }] }),
    });
    expect(changed.version).toBe(2);
  });
});

describe("feedback forms: placements", () => {
  it("round-trips placements and link text to the public projection", async () => {
    const { t, admin } = await setup();
    const placements = { header: true, sidebar: true, userMenu: false, footer: false };
    const formId = await createForm(t, admin, {
      display: { ...DEFAULT_DISPLAY, mode: "passive", placements, entryLabel: "Report a bug" },
    });
    const [served] = await t.query(api.feedbackForms.getActiveForms, {});
    expect(served.display).toMatchObject({ placements, entryLabel: "Report a bug" });
    await admin.mutation(api.feedbackForms.update, {
      formId,
      config: formConfig({ display: { ...DEFAULT_DISPLAY, mode: "passive", placements: { ...placements, header: false } } }),
    });
    const [after] = await t.query(api.feedbackForms.getActiveForms, {});
    expect(after.display.placements?.header).toBe(false);
  });
});

describe("feedback forms: public visibility", () => {
  it("serves only active, in-schedule forms with a minimal projection", async () => {
    const { t, admin } = await setup();
    await createForm(t, admin, { slug: "live" });
    await createForm(t, admin, { slug: "draft", status: "draft" });
    await createForm(t, admin, { slug: "off", status: "inactive" });
    await createForm(t, admin, { slug: "later", schedule: { startsAt: Date.now() + 86_400_000 } });
    await createForm(t, admin, { slug: "over", schedule: { endsAt: Date.now() - 1 } });
    const forms = await t.query(api.feedbackForms.getActiveForms, {});
    expect(forms.map((f) => f.slug)).toEqual(["live"]);
    expect(forms[0]).not.toHaveProperty("name");
    expect(forms[0]).not.toHaveProperty("responseCount");
  });
});

describe("feedback submissions", () => {
  it("accepts valid answers, cleans them and updates counters and prompt state", async () => {
    const { t, admin, userAId } = await setup();
    const formId = await createForm(t, admin);
    const user = asUser(t, userAId);
    await user.mutation(api.feedbackSubmissions.submit, { formId, answers: { stars: 4, notes: "  nice  " }, route: "/about" });
    const form = await admin.query(api.feedbackForms.get, { formId });
    expect(form?.responseCount).toBe(1);
    const state = await user.query(api.feedbackForms.getMyPromptState, {});
    expect(state[formId].submittedAt).toBeTypeOf("number");
    const rows = await t.run((ctx) => ctx.db.query("feedbackResponses").collect());
    expect(rows[0]).toMatchObject({ answers: { stars: 4, notes: "nice" }, formId, reviewStatus: "new", surveyType: "beta" });
  });

  it("rejects invalid answers, unknown keys and closed forms", async () => {
    const { t, admin } = await setup();
    const formId = await createForm(t, admin);
    await expect(t.mutation(api.feedbackSubmissions.submit, { formId, answers: { pick: "a" } })).rejects.toThrow(/Overall: This question is required/);
    await expect(t.mutation(api.feedbackSubmissions.submit, { formId, answers: { stars: 9 } })).rejects.toThrow(/1 to 5/);
    await expect(t.mutation(api.feedbackSubmissions.submit, { formId, answers: { stars: 3, evil: "x" } })).rejects.toThrow(/Unknown question/);
    await admin.mutation(api.feedbackForms.setStatus, { formId, status: "inactive" });
    await expect(t.mutation(api.feedbackSubmissions.submit, { formId, answers: { stars: 3 } })).rejects.toThrow(/no longer accepting/);
  });

  it("enforces audience targeting", async () => {
    const { t, admin, userAId } = await setup();
    const formId = await createForm(t, admin, { targeting: { audience: "signed_in", includeRoutes: [], excludeRoutes: [] } });
    await expect(t.mutation(api.feedbackSubmissions.submit, { formId, answers: { stars: 3 } })).rejects.toThrow(/Sign in/);
    await asUser(t, userAId).mutation(api.feedbackSubmissions.submit, { formId, answers: { stars: 3 } });
  });

  it("blocks resubmission by a signed-in user", async () => {
    const { t, admin, userAId } = await setup();
    const formId = await createForm(t, admin);
    const user = asUser(t, userAId);
    await user.mutation(api.feedbackSubmissions.submit, { formId, answers: { stars: 3 } });
    await expect(user.mutation(api.feedbackSubmissions.submit, { formId, answers: { stars: 4 } })).rejects.toThrow(/already/);
  });

  it("records dismissals for signed-in users only", async () => {
    const { t, admin, userAId } = await setup();
    const formId = await createForm(t, admin);
    await t.mutation(api.feedbackForms.recordPromptEvent, { formId, event: "dismissed" });
    const user = asUser(t, userAId);
    await user.mutation(api.feedbackForms.recordPromptEvent, { formId, event: "dismissed" });
    await user.mutation(api.feedbackForms.recordPromptEvent, { formId, event: "dismissed" });
    const state = await user.query(api.feedbackForms.getMyPromptState, {});
    expect(state[formId].dismissCount).toBe(2);
    expect(await t.query(api.feedbackForms.getMyPromptState, {})).toEqual({});
  });

  it("refuses to delete a form that has responses", async () => {
    const { t, admin } = await setup();
    const formId = await createForm(t, admin);
    await t.mutation(api.feedbackSubmissions.submit, { formId, answers: { stars: 3 } });
    await expect(admin.mutation(api.feedbackForms.remove, { formId })).rejects.toThrow(/Deactivate/);
  });
});

describe("feedback analytics", () => {
  it("summarises exactly the submitted answers with filters and pagination", async () => {
    const { t, admin, userAId, userBId } = await setup();
    const formId = await createForm(t, admin);
    await asUser(t, userAId).mutation(api.feedbackSubmissions.submit, { formId, answers: { stars: 5, pick: "a" } });
    await asUser(t, userBId).mutation(api.feedbackSubmissions.submit, { formId, answers: { stars: 3, pick: "a", notes: "hm" } });
    await t.mutation(api.feedbackSubmissions.submit, { formId, answers: { stars: 1, pick: "b" } });

    const summary = await admin.query(api.feedbackAnalytics.getFormSummary, { formId });
    expect(summary.analytics).toMatchObject({ total: 3, signedIn: 2, anonymous: 1 });
    const stars = summary.analytics.fields.find((f) => f.fieldId === "stars");
    expect(stars).toMatchObject({ kind: "numeric", average: 3, distribution: [1, 0, 1, 0, 1] });

    const anon = await admin.query(api.feedbackAnalytics.getFormSummary, { formId, audience: "anonymous" });
    expect(anon.analytics.total).toBe(1);

    const page1 = await admin.query(api.feedbackAnalytics.listResponses, { formId, paginationOpts: { numItems: 2, cursor: null } });
    expect(page1.page).toHaveLength(2);
    expect(page1.isDone).toBe(false);
    const page2 = await admin.query(api.feedbackAnalytics.listResponses, { formId, paginationOpts: { numItems: 2, cursor: page1.continueCursor } });
    expect(page2.page).toHaveLength(1);

    await admin.mutation(api.feedbackAnalytics.setReviewStatus, { responseIds: [page1.page[0]._id], status: "reviewed" });
    const reviewed = await admin.query(api.feedbackAnalytics.listResponses, {
      formId,
      reviewStatus: "reviewed",
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(reviewed.page).toHaveLength(1);
    const fresh = await admin.query(api.feedbackAnalytics.getFormSummary, { formId, reviewStatus: "new" });
    expect(fresh.analytics.total).toBe(2);

    const overview = await admin.query(api.feedbackAnalytics.getOverview, {});
    expect(overview.forms[0]).toMatchObject({ responseCount: 3, newCount: 2, lifecycle: "active" });
  });
});

describe("feedback migration", () => {
  it("seeds legacy forms idempotently and links old rows without rewriting them", async () => {
    const { t, admin, userAId } = await setup();
    const legacyRows = [
      { userId: userAId, surveyType: "general", surveyVersion: "2.0", uiuxRating: 4, featureRatings: { timer: 5 }, recommendScore: 9, additionalComments: "old", createdAt: 1000 },
      { surveyType: "general", surveyVersion: "1.0", uiuxRating: 2, createdAt: 2000 },
      { surveyType: "coach-volunteer", surveyVersion: "1.1", customResponses: { whyInterested: "teach" }, createdAt: 3000 },
    ];
    await t.run(async (ctx) => {
      for (const row of legacyRows) await ctx.db.insert("feedbackResponses", row as never);
    });

    const first = await t.mutation(internal.feedbackMigrations.seedLegacyForms, {});
    expect(first.created).toEqual(["general", "coach", "cubie"]);
    expect((await t.mutation(internal.feedbackMigrations.seedLegacyForms, {})).created).toEqual([]);

    await t.mutation(internal.feedbackMigrations.backfillResponseFormIds, { batchSize: 2 });
    await t.finishAllScheduledFunctions(() => {});
    // Re-running links nothing new and does not double count.
    await t.mutation(internal.feedbackMigrations.backfillResponseFormIds, {});
    await t.finishAllScheduledFunctions(() => {});

    const rows = await t.run((ctx) => ctx.db.query("feedbackResponses").collect());
    expect(rows.every((r) => r.formId)).toBe(true);
    const original = rows.find((r) => r.createdAt === 1000)!;
    expect(original).toMatchObject({ uiuxRating: 4, featureRatings: { timer: 5 }, recommendScore: 9, additionalComments: "old" });
    expect(original.answers).toBeUndefined();

    const forms = await admin.query(api.feedbackForms.list, {});
    const general = forms.find((f) => f.slug === "general")!;
    const volunteer = forms.find((f) => f.legacySurveyType === "coach-volunteer")!;
    expect(general.responseCount).toBe(2);
    expect(volunteer).toMatchObject({ status: "inactive", responseCount: 1 });

    const summary = await admin.query(api.feedbackAnalytics.getFormSummary, { formId: general._id });
    const uiux = summary.analytics.fields.find((f) => f.fieldId === "uiux");
    expect(uiux).toMatchObject({ kind: "numeric", answered: 2, average: 3 });
    const nps = summary.analytics.fields.find((f) => f.fieldId === "recommend");
    expect(nps).toMatchObject({ answered: 1 });

    const volunteerSummary = await admin.query(api.feedbackAnalytics.getFormSummary, { formId: volunteer._id });
    expect(volunteerSummary.analytics.fields.find((f) => f.fieldId === "custom_whyInterested")).toMatchObject({
      kind: "text",
      samples: [{ text: "teach" }],
    });
  });

  it("links new legacy-endpoint submissions to the migrated form", async () => {
    const { t, admin } = await setup();
    await t.mutation(internal.feedbackMigrations.seedLegacyForms, {});
    await t.mutation(api.feedbackResponses.submitFeedback, { uiuxRating: 5 });
    const general = (await admin.query(api.feedbackForms.list, {})).find((f) => f.slug === "general")!;
    expect(general.responseCount).toBe(1);
    await expect(t.mutation(api.feedbackResponses.submitFeedback, { surveyType: "made-up" })).rejects.toThrow(/Unknown survey type/);
  });
});

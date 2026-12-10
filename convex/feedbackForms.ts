import { v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { getOptionalUser, requireAdmin } from "./auth";
import { formConfigFields, formStatusValidator } from "./feedbackValidators";
import { validateFormConfig } from "../lib/feedback/validation";
import { getFormLifecycle } from "../lib/feedback/lifecycle";
import type { FeedbackFormConfig, PublicFeedbackForm, PromptState } from "../lib/feedback/types";

/*
 * Feedback form definitions. Admins manage forms here; the public client
 * only ever sees `getActiveForms`, a minimal projection of live forms.
 */

const configArgs = v.object(formConfigFields);

function assertValid(config: FeedbackFormConfig) {
  const errors = validateFormConfig(config);
  const entries = Object.entries(errors);
  if (entries.length > 0) {
    const [key, message] = entries[0];
    throw new Error(`Invalid form: ${key}: ${message}`);
  }
}

async function assertSlugFree(ctx: QueryCtx, slug: string, except?: Id<"feedbackForms">) {
  const existing = await ctx.db
    .query("feedbackForms")
    .withIndex("by_slug", (q) => q.eq("slug", slug))
    .first();
  if (existing && existing._id !== except) {
    throw new Error(`A form with the slug "${slug}" already exists`);
  }
}

function normalizeConfig(config: FeedbackFormConfig): FeedbackFormConfig {
  return {
    ...config,
    slug: config.slug.trim(),
    name: config.name.trim(),
    title: config.title.trim(),
    description: config.description?.trim() || undefined,
    successMessage: config.successMessage.trim(),
    targeting: {
      ...config.targeting,
      includeRoutes: [...new Set(config.targeting.includeRoutes.map((r) => r.trim()).filter(Boolean))],
      excludeRoutes: [...new Set(config.targeting.excludeRoutes.map((r) => r.trim()).filter(Boolean))],
    },
  };
}

function withLifecycle(form: Doc<"feedbackForms">, now: number) {
  return { ...form, lifecycle: getFormLifecycle(form, now) };
}

// ---------------------------------------------------------------- admin

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const now = Date.now();
    const forms = await ctx.db.query("feedbackForms").collect();
    return forms
      .map((f) => withLifecycle(f, now))
      .sort((a, b) => b.priority - a.priority || b.updatedAt - a.updatedAt);
  },
});

export const get = query({
  args: { formId: v.id("feedbackForms") },
  handler: async (ctx, { formId }) => {
    await requireAdmin(ctx);
    const form = await ctx.db.get(formId);
    return form ? withLifecycle(form, Date.now()) : null;
  },
});

export const create = mutation({
  args: { config: configArgs },
  handler: async (ctx, { config }) => {
    const admin = await requireAdmin(ctx);
    const clean = normalizeConfig(config);
    assertValid(clean);
    await assertSlugFree(ctx, clean.slug);
    const now = Date.now();
    return await ctx.db.insert("feedbackForms", {
      ...clean,
      version: 1,
      responseCount: 0,
      createdAt: now,
      updatedAt: now,
      updatedBy: admin._id,
    });
  },
});

export const update = mutation({
  args: { formId: v.id("feedbackForms"), config: configArgs },
  handler: async (ctx, { formId, config }) => {
    const admin = await requireAdmin(ctx);
    const form = await ctx.db.get(formId);
    if (!form) throw new Error("Form not found");
    const clean = normalizeConfig(config);
    assertValid(clean);
    if (clean.slug !== form.slug) await assertSlugFree(ctx, clean.slug, formId);
    // A new version marks responses collected under different questions.
    const fieldsChanged = JSON.stringify(clean.fields) !== JSON.stringify(form.fields);
    await ctx.db.patch(formId, {
      ...clean,
      version: fieldsChanged ? form.version + 1 : form.version,
      updatedAt: Date.now(),
      updatedBy: admin._id,
    });
    return { version: fieldsChanged ? form.version + 1 : form.version };
  },
});

export const setStatus = mutation({
  args: { formId: v.id("feedbackForms"), status: formStatusValidator },
  handler: async (ctx, { formId, status }) => {
    const admin = await requireAdmin(ctx);
    const form = await ctx.db.get(formId);
    if (!form) throw new Error("Form not found");
    await ctx.db.patch(formId, { status, updatedAt: Date.now(), updatedBy: admin._id });
  },
});

export const duplicate = mutation({
  args: { formId: v.id("feedbackForms") },
  handler: async (ctx, { formId }) => {
    const admin = await requireAdmin(ctx);
    const form = await ctx.db.get(formId);
    if (!form) throw new Error("Form not found");
    let slug = `${form.slug}-copy`.slice(0, 60);
    for (let n = 2; await ctx.db.query("feedbackForms").withIndex("by_slug", (q) => q.eq("slug", slug)).first(); n++) {
      slug = `${form.slug.slice(0, 52)}-copy-${n}`;
    }
    const now = Date.now();
    return await ctx.db.insert("feedbackForms", {
      slug,
      name: `${form.name} (copy)`.slice(0, 120),
      title: form.title,
      description: form.description,
      successMessage: form.successMessage,
      status: "draft",
      priority: form.priority,
      fields: form.fields,
      targeting: form.targeting,
      schedule: form.schedule,
      display: form.display,
      version: 1,
      responseCount: 0,
      createdAt: now,
      updatedAt: now,
      updatedBy: admin._id,
    });
  },
});

/** Hard delete is only for forms that never collected a response. */
export const remove = mutation({
  args: { formId: v.id("feedbackForms") },
  handler: async (ctx, { formId }) => {
    await requireAdmin(ctx);
    const form = await ctx.db.get(formId);
    if (!form) return;
    const anyResponse = await ctx.db
      .query("feedbackResponses")
      .withIndex("by_form_created", (q) => q.eq("formId", formId))
      .first();
    if (anyResponse || form.responseCount > 0) {
      throw new Error("This form has responses. Deactivate it instead of deleting it.");
    }
    const states = await ctx.db
      .query("feedbackPromptState")
      .withIndex("by_form", (q) => q.eq("formId", formId))
      .collect();
    for (const s of states) await ctx.db.delete(s._id);
    await ctx.db.delete(formId);
  },
});

// ---------------------------------------------------------------- public

/** Live forms, minimal projection. Drafts, inactive and out-of-schedule forms are never sent. */
export const getActiveForms = query({
  args: {},
  handler: async (ctx): Promise<PublicFeedbackForm[]> => {
    const now = Date.now();
    const forms = await ctx.db
      .query("feedbackForms")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .collect();
    return forms
      .filter((f) => getFormLifecycle(f, now) === "active")
      .map((f) => ({
        _id: f._id,
        slug: f.slug,
        title: f.title,
        description: f.description,
        successMessage: f.successMessage,
        priority: f.priority,
        fields: f.fields,
        targeting: f.targeting,
        schedule: f.schedule,
        display: f.display,
        version: f.version,
        updatedAt: f.updatedAt,
      }));
  },
});

/** The signed-in user's prompt history, keyed by form id. Empty when signed out. */
export const getMyPromptState = query({
  args: {},
  handler: async (ctx): Promise<Record<string, PromptState>> => {
    const user = await getOptionalUser(ctx);
    if (!user) return {};
    const rows = await ctx.db
      .query("feedbackPromptState")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .collect();
    return Object.fromEntries(
      rows.map((r) => [
        r.formId,
        {
          dismissCount: r.dismissCount,
          lastDismissedAt: r.lastDismissedAt,
          lastShownAt: r.lastShownAt,
          submittedAt: r.submittedAt,
        },
      ]),
    );
  },
});

export async function upsertPromptState(
  ctx: MutationCtx,
  userId: Id<"users">,
  formId: Id<"feedbackForms">,
  patch: (current: PromptState) => PromptState,
) {
  const existing = await ctx.db
    .query("feedbackPromptState")
    .withIndex("by_user_form", (q) => q.eq("userId", userId).eq("formId", formId))
    .first();
  const current: PromptState = existing ?? { dismissCount: 0 };
  const next = patch(current);
  if (existing) await ctx.db.patch(existing._id, next);
  else await ctx.db.insert("feedbackPromptState", { userId, formId, ...next });
}

/** Records that a prompt was shown or dismissed. A no-op for signed-out users (they use localStorage). */
export const recordPromptEvent = mutation({
  args: {
    formId: v.id("feedbackForms"),
    event: v.union(v.literal("shown"), v.literal("dismissed")),
  },
  handler: async (ctx, { formId, event }) => {
    const user = await getOptionalUser(ctx);
    if (!user) return;
    const form = await ctx.db.get(formId);
    if (!form) return;
    const now = Date.now();
    await upsertPromptState(ctx, user._id, formId, (s) =>
      event === "shown"
        ? { ...s, lastShownAt: now }
        : { ...s, dismissCount: s.dismissCount + 1, lastDismissedAt: now },
    );
  },
});

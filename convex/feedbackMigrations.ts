import { v } from "convex/values";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  LEGACY_FORM_SEEDS,
  deriveLegacyFields,
  legacySlug,
  mergeLegacyFields,
} from "../lib/feedback/legacyForms";
import { DEFAULT_DISPLAY } from "../lib/feedback/types";

/*
 * One-off, idempotent migration to the form platform. Safe to re-run.
 *
 *   npx convex run feedbackMigrations:seedLegacyForms
 *   npx convex run feedbackMigrations:backfillResponseFormIds
 *
 * Nothing is deleted and no legacy column is rewritten: the backfill only
 * adds `formId` to old rows and recomputes the form counters.
 */

export const seedLegacyForms = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const created: string[] = [];
    for (const seed of LEGACY_FORM_SEEDS) {
      const bySlug = await ctx.db
        .query("feedbackForms")
        .withIndex("by_slug", (q) => q.eq("slug", seed.slug))
        .first();
      const byLegacy = await ctx.db
        .query("feedbackForms")
        .withIndex("by_legacy_type", (q) => q.eq("legacySurveyType", seed.legacySurveyType))
        .first();
      if (bySlug || byLegacy) continue;
      await ctx.db.insert("feedbackForms", {
        ...seed,
        version: 1,
        responseCount: 0,
        createdAt: now,
        updatedAt: now,
      });
      created.push(seed.slug);
    }
    return { created };
  },
});

async function formForSurveyType(
  ctx: MutationCtx,
  surveyType: string,
  row: Doc<"feedbackResponses">,
): Promise<Doc<"feedbackForms">> {
  const existing = await ctx.db
    .query("feedbackForms")
    .withIndex("by_legacy_type", (q) => q.eq("legacySurveyType", surveyType))
    .first();
  const derived = deriveLegacyFields(row as unknown as Record<string, unknown>);

  if (existing) {
    // Rows of one legacy type may use different columns; widen the form so
    // every historical answer stays visible.
    const merged = mergeLegacyFields(existing.fields, existing.legacyFieldMap ?? {}, derived);
    if (merged.changed) {
      await ctx.db.patch(existing._id, { fields: merged.fields, legacyFieldMap: merged.map });
      return { ...existing, fields: merged.fields, legacyFieldMap: merged.map };
    }
    return existing;
  }

  let slug = legacySlug(surveyType);
  for (let n = 2; await ctx.db.query("feedbackForms").withIndex("by_slug", (q) => q.eq("slug", slug)).first(); n++) {
    slug = `${legacySlug(surveyType).slice(0, 55)}-${n}`;
  }
  const merged = mergeLegacyFields([], {}, derived);
  const fields = merged.fields.length
    ? merged.fields
    : [{ id: "response", type: "long_text" as const, label: "Response", required: false }];
  const now = Date.now();
  const id = await ctx.db.insert("feedbackForms", {
    slug,
    name: `Legacy: ${surveyType}`.slice(0, 120),
    title: surveyType,
    successMessage: "Thank you for your feedback!",
    status: "inactive",
    priority: 0,
    fields,
    targeting: { audience: "all", includeRoutes: [], excludeRoutes: [] },
    schedule: {},
    display: { ...DEFAULT_DISPLAY, mode: "passive" },
    legacySurveyType: surveyType,
    legacyFieldMap: merged.map,
    version: 1,
    responseCount: 0,
    createdAt: now,
    updatedAt: now,
  });
  return (await ctx.db.get(id))!;
}

export const backfillResponseFormIds = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())), batchSize: v.optional(v.number()) },
  handler: async (ctx, { cursor, batchSize }) => {
    const page = await ctx.db
      .query("feedbackResponses")
      .withIndex("by_created")
      .paginate({ cursor: cursor ?? null, numItems: Math.min(batchSize ?? 200, 500) });

    const added = new Map<Id<"feedbackForms">, { count: number; last: number }>();
    let linked = 0;

    for (const row of page.page) {
      if (row.formId) continue;
      const form = await formForSurveyType(ctx, row.surveyType, row);
      await ctx.db.patch(row._id, { formId: form._id });
      const acc = added.get(form._id) ?? { count: 0, last: 0 };
      added.set(form._id, { count: acc.count + 1, last: Math.max(acc.last, row.createdAt) });
      linked++;
    }

    for (const [formId, { count, last }] of added) {
      const form = await ctx.db.get(formId);
      if (!form) continue;
      await ctx.db.patch(formId, {
        responseCount: form.responseCount + count,
        lastResponseAt: Math.max(form.lastResponseAt ?? 0, last),
      });
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.feedbackMigrations.backfillResponseFormIds, {
        cursor: page.continueCursor,
        batchSize,
      });
    }
    return { linked, isDone: page.isDone };
  },
});

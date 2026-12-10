import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAdmin } from "./auth";
import { reviewStatusValidator } from "./feedbackValidators";
import { aggregateResponses } from "../lib/feedback/analytics";
import { normalizeAnswers } from "../lib/feedback/normalize";
import { getFormLifecycle } from "../lib/feedback/lifecycle";
import type { Answers } from "../lib/feedback/types";

/*
 * Admin analytics over feedback responses. Every read goes through the
 * by_form_created index with a date range, and summaries are capped at
 * SUMMARY_ROW_LIMIT rows (flagged `truncated`) so a busy form can never
 * blow the query's read budget.
 */

export const SUMMARY_ROW_LIMIT = 5000;

const filterArgs = {
  from: v.optional(v.number()),
  to: v.optional(v.number()),
  reviewStatus: v.optional(reviewStatusValidator),
  audience: v.optional(v.union(v.literal("signed_in"), v.literal("anonymous"))),
};

type Filters = {
  from?: number;
  to?: number;
  reviewStatus?: "new" | "reviewed" | "archived";
  audience?: "signed_in" | "anonymous";
};

function rangeQuery(ctx: QueryCtx, formId: Id<"feedbackForms">, f: Filters) {
  return ctx.db.query("feedbackResponses").withIndex("by_form_created", (q) => {
    const base = q.eq("formId", formId);
    if (f.from !== undefined && f.to !== undefined) return base.gte("createdAt", f.from).lt("createdAt", f.to);
    if (f.from !== undefined) return base.gte("createdAt", f.from);
    if (f.to !== undefined) return base.lt("createdAt", f.to);
    return base;
  });
}

/** Legacy rows have no reviewStatus; they count as "new". */
function effectiveStatus(row: Doc<"feedbackResponses">) {
  return row.reviewStatus ?? "new";
}

function matchesFilters(row: Doc<"feedbackResponses">, f: Filters) {
  if (f.reviewStatus && effectiveStatus(row) !== f.reviewStatus) return false;
  if (f.audience === "signed_in" && !row.userId) return false;
  if (f.audience === "anonymous" && row.userId) return false;
  return true;
}

async function withUserNames<T extends { userId?: Id<"users"> }>(ctx: QueryCtx, rows: T[]) {
  const ids = [...new Set(rows.map((r) => r.userId).filter((id): id is Id<"users"> => !!id))];
  const users = await Promise.all(ids.map((id) => ctx.db.get(id)));
  const names = new Map(ids.map((id, i) => [id, users[i]]));
  return rows.map((r) => {
    const user = r.userId ? names.get(r.userId) : undefined;
    return {
      ...r,
      userName: r.userId ? (user?.name ?? "Deleted user") : undefined,
      userWcaId: user?.wcaId,
    };
  });
}

function toView(row: Doc<"feedbackResponses">, form: Doc<"feedbackForms">) {
  const answers: Answers = normalizeAnswers(
    row as unknown as Record<string, unknown> & { answers?: Answers },
    form.legacyFieldMap,
  );
  return {
    _id: row._id,
    createdAt: row.createdAt,
    userId: row.userId,
    route: row.route,
    userAgent: row.userAgent,
    formVersion: row.formVersion ?? null,
    surveyVersion: row.surveyVersion,
    reviewStatus: effectiveStatus(row),
    legacy: !row.answers,
    answers,
  };
}

async function requireForm(ctx: QueryCtx, formId: Id<"feedbackForms">) {
  const form = await ctx.db.get(formId);
  if (!form) throw new Error("Form not found");
  return form;
}

/** Every form with lifecycle and counts, plus responses not linked to any form. */
export const getOverview = query({
  args: { from: v.optional(v.number()), to: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const now = Date.now();
    const forms = await ctx.db.query("feedbackForms").collect();
    const rows = await Promise.all(
      forms.map(async (form) => {
        const hasRange = args.from !== undefined || args.to !== undefined;
        const inRange = hasRange
          ? (await rangeQuery(ctx, form._id, args).take(SUMMARY_ROW_LIMIT + 1)).length
          : form.responseCount;
        const newCount = (
          await ctx.db
            .query("feedbackResponses")
            .withIndex("by_form_created", (q) => q.eq("formId", form._id))
            .filter((q) => q.or(q.eq(q.field("reviewStatus"), "new"), q.eq(q.field("reviewStatus"), undefined)))
            .take(SUMMARY_ROW_LIMIT + 1)
        ).length;
        return {
          _id: form._id,
          slug: form.slug,
          name: form.name,
          title: form.title,
          status: form.status,
          lifecycle: getFormLifecycle(form, now),
          priority: form.priority,
          mode: form.display.mode,
          version: form.version,
          responseCount: form.responseCount,
          lastResponseAt: form.lastResponseAt,
          inRange: Math.min(inRange, SUMMARY_ROW_LIMIT),
          newCount: Math.min(newCount, SUMMARY_ROW_LIMIT),
          truncated: inRange > SUMMARY_ROW_LIMIT || newCount > SUMMARY_ROW_LIMIT,
        };
      }),
    );
    const unassigned = (
      await ctx.db
        .query("feedbackResponses")
        .withIndex("by_form_created", (q) => q.eq("formId", undefined))
        .take(SUMMARY_ROW_LIMIT + 1)
    ).length;
    return {
      forms: rows.sort((a, b) => b.priority - a.priority || b.responseCount - a.responseCount),
      unassigned,
    };
  },
});

/** Per-field analytics for one form over a date range. */
export const getFormSummary = query({
  args: { formId: v.id("feedbackForms"), ...filterArgs },
  handler: async (ctx, { formId, ...filters }) => {
    await requireAdmin(ctx);
    const form = await requireForm(ctx, formId);
    const raw = await rangeQuery(ctx, formId, filters).order("desc").take(SUMMARY_ROW_LIMIT + 1);
    const truncated = raw.length > SUMMARY_ROW_LIMIT;
    const rows = raw
      .slice(0, SUMMARY_ROW_LIMIT)
      .filter((r) => matchesFilters(r, filters))
      .map((r) => toView(r, form));
    const analytics = aggregateResponses(
      form.fields,
      rows.map((r) => ({ answers: r.answers, createdAt: r.createdAt, signedIn: !!r.userId })),
    );
    return {
      form: { _id: form._id, name: form.name, title: form.title, fields: form.fields, version: form.version },
      analytics,
      truncated,
    };
  },
});

/** Paginated responses (newest first) with normalized answers. */
export const listResponses = query({
  args: { formId: v.id("feedbackForms"), ...filterArgs, paginationOpts: paginationOptsValidator },
  handler: async (ctx, { formId, paginationOpts, ...filters }) => {
    await requireAdmin(ctx);
    const form = await requireForm(ctx, formId);
    const page = await rangeQuery(ctx, formId, filters)
      .order("desc")
      .filter((q) => {
        const conditions = [];
        if (filters.reviewStatus === "new") {
          conditions.push(q.or(q.eq(q.field("reviewStatus"), "new"), q.eq(q.field("reviewStatus"), undefined)));
        } else if (filters.reviewStatus) {
          conditions.push(q.eq(q.field("reviewStatus"), filters.reviewStatus));
        }
        if (filters.audience === "signed_in") conditions.push(q.neq(q.field("userId"), undefined));
        if (filters.audience === "anonymous") conditions.push(q.eq(q.field("userId"), undefined));
        return conditions.length ? q.and(...conditions) : true;
      })
      .paginate(paginationOpts);
    return {
      ...page,
      page: await withUserNames(ctx, page.page.map((r) => toView(r, form))),
    };
  },
});

export const getResponse = query({
  args: { responseId: v.id("feedbackResponses") },
  handler: async (ctx, { responseId }) => {
    await requireAdmin(ctx);
    const row = await ctx.db.get(responseId);
    if (!row?.formId) return null;
    const form = await requireForm(ctx, row.formId);
    const [view] = await withUserNames(ctx, [toView(row, form)]);
    return { ...view, fields: form.fields, formName: form.name };
  },
});

export const setReviewStatus = mutation({
  args: {
    responseIds: v.array(v.id("feedbackResponses")),
    status: reviewStatusValidator,
  },
  handler: async (ctx, { responseIds, status }) => {
    await requireAdmin(ctx);
    if (responseIds.length > 100) throw new Error("At most 100 responses at a time");
    for (const id of responseIds) {
      const row = await ctx.db.get(id);
      if (row) await ctx.db.patch(id, { reviewStatus: status });
    }
  },
});

/** All responses for export (same row cap as summaries). */
export const exportResponses = query({
  args: { formId: v.id("feedbackForms"), ...filterArgs },
  handler: async (ctx, { formId, ...filters }) => {
    await requireAdmin(ctx);
    const form = await requireForm(ctx, formId);
    const raw = await rangeQuery(ctx, formId, filters).order("desc").take(SUMMARY_ROW_LIMIT + 1);
    const rows = raw
      .slice(0, SUMMARY_ROW_LIMIT)
      .filter((r) => matchesFilters(r, filters))
      .map((r) => toView(r, form));
    return {
      form: { name: form.name, slug: form.slug, fields: form.fields },
      rows: await withUserNames(ctx, rows),
      truncated: raw.length > SUMMARY_ROW_LIMIT,
    };
  },
});

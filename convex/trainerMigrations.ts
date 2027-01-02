import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { getPreferencesRow } from "./notificationModel";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { getDailyStats, toState } from "./trainerModel";

/*
 * One-off, idempotent migration to the unified trainer. Safe to re-run, and
 * the trainer works before it finishes because old rows convert on read.
 *
 *   npx convex run trainerMigrations:backfillProgress
 *   npx convex run trainerMigrations:backfillDailyStats
 *   npx convex run trainerMigrations:recountSets
 *
 * Nothing is deleted. Stages, due dates and counters are kept as they are.
 */

const batchArgs = {
  cursor: v.optional(v.union(v.string(), v.null())),
  batchSize: v.optional(v.number()),
};

/** Stores the FSRS state and set id that are otherwise derived on every read. */
export const backfillProgress = internalMutation({
  args: batchArgs,
  handler: async (ctx, { cursor, batchSize }) => {
    const page = await ctx.db
      .query("userAlgorithmProgress")
      .paginate({ cursor: cursor ?? null, numItems: Math.min(batchSize ?? 200, 500) });

    let updated = 0;
    for (const row of page.page) {
      const needsSet = row.setId === undefined && row.caseId !== undefined;
      if (row.stability !== undefined && !needsSet) continue;
      const item = needsSet && row.caseId ? await ctx.db.get(row.caseId) : null;
      const state = toState(row);
      await ctx.db.patch(row._id, {
        stability: state.stability,
        difficulty: state.difficulty,
        learningStep: state.learningStep,
        consecutiveCorrect: state.consecutiveCorrect,
        recentRatings: state.recentRatings,
        setId: row.setId ?? item?.setId,
      });
      updated++;
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.trainerMigrations.backfillProgress, {
        cursor: page.continueCursor,
        batchSize,
      });
    }
    return { updated, isDone: page.isDone };
  },
});

/**
 * Corrects each set's stored case count. A count that is too high means the
 * set can never be finished.
 */
export const recountSets = internalMutation({
  args: {},
  handler: async (ctx) => {
    const corrected: string[] = [];
    // The catalogue has a handful of sets, so reading them all is fine.
    for (const set of await ctx.db.query("algorithmSets").collect()) {
      const cases = await ctx.db
        .query("algorithmCases")
        .withIndex("by_set", (q) => q.eq("setId", set._id))
        .collect();
      if (cases.length === set.caseCount) continue;
      await ctx.db.patch(set._id, { caseCount: cases.length });
      corrected.push(`${set.name}: ${set.caseCount} -> ${cases.length}`);
    }
    return { corrected };
  },
});

function dayKeyIn(timeZone: string, timestamp: number): string {
  const format = (zone: string) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(timestamp);
  try {
    return format(timeZone);
  } catch {
    // The stored zone comes from the browser and may be unknown here.
    return format("UTC");
  }
}

/**
 * Rebuilds past activity from practice sessions, the only record of it before
 * the review log. Works one user at a time, and skips any day that already has
 * totals, so neither a re-run nor new reviews are counted twice.
 */
export const backfillDailyStats = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db
      .query("users")
      .paginate({ cursor: cursor ?? null, numItems: 10 });

    let created = 0;
    for (const user of page.page) {
      const preferences = await getPreferencesRow(ctx, user._id);
      created += await backfillUser(user._id, preferences?.timeZone ?? "UTC");
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.trainerMigrations.backfillDailyStats, {
        cursor: page.continueCursor,
      });
    }
    return { created, isDone: page.isDone };

    async function backfillUser(userId: Id<"users">, timeZone: string) {
      const sessions = await ctx.db
        .query("algorithmPracticeSessions")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .collect();
      const days = new Map<string, { reviews: number; correct: number }>();
      for (const session of sessions) {
        // Sessions with a mode were recorded alongside the review log.
        if (session.mode !== undefined) continue;
        const key = dayKeyIn(timeZone, session.createdAt);
        const day = days.get(key) ?? { reviews: 0, correct: 0 };
        days.set(key, {
          reviews: day.reviews + session.casesReviewed,
          correct:
            day.correct + Math.round((session.casesReviewed * session.accuracyRate) / 100),
        });
      }
      let inserted = 0;
      for (const [dayKey, totals] of days) {
        if (await getDailyStats(ctx, userId, dayKey)) continue;
        await ctx.db.insert("algorithmDailyStats", {
          userId,
          dayKey,
          ...totals,
          spacedReviews: 0,
          spacedCorrect: 0,
          limitedReviews: 0,
          newLearned: 0,
        });
        inserted++;
      }
      return inserted;
    }
  },
});

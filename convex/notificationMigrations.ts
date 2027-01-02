import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { activeDevices, getPreferencesRow, savePreferences } from "./notificationModel";
import { isValidTimeZone, parseTime } from "../lib/notifications/schedule";

/*
 * One-off, idempotent move of notification settings from columns on `users` to
 * the notificationPreferences table.
 *
 * The schema no longer has those columns, and Convex refuses a deploy while
 * stored rows still do. On a deployment that has them:
 *
 *   1. In schema.ts, pass `{ schemaValidation: false }` as the second argument
 *      of defineSchema, and deploy.
 *   2. npx convex run notificationMigrations:start
 *   3. Remove the argument and deploy again.
 *
 * Each user's settings are copied and their old columns cleared in the same
 * transaction. Someone who already has a preferences row keeps it. The next
 * notification is scheduled from now on, so nothing due earlier goes out late.
 */

interface LegacySettings {
  algorithmReminders?: boolean;
  coachingDailyPracticeReminder?: boolean;
  coachingDailyPracticeTime?: string;
  coachingStreakAlerts?: boolean;
  coachingWeeklySummary?: boolean;
  coachingGoalProgressUpdates?: boolean;
  notificationTimeZone?: string;
}

const CLEARED: Record<keyof LegacySettings, undefined> = {
  algorithmReminders: undefined,
  coachingDailyPracticeReminder: undefined,
  coachingDailyPracticeTime: undefined,
  coachingStreakAlerts: undefined,
  coachingWeeklySummary: undefined,
  coachingGoalProgressUpdates: undefined,
  notificationTimeZone: undefined,
};

function toUpdate(old: LegacySettings) {
  const time = old.coachingDailyPracticeTime;
  const timeZone = old.notificationTimeZone;
  const categories = {
    algorithms: old.algorithmReminders,
    practice: old.coachingDailyPracticeReminder,
    streak: old.coachingStreakAlerts,
    weekly: old.coachingWeeklySummary,
    goals: old.coachingGoalProgressUpdates,
  };
  return {
    time: time && parseTime(time) !== null ? time : undefined,
    timeZone: timeZone && isValidTimeZone(timeZone) ? timeZone : undefined,
    // Left out rather than undefined, which would overwrite the default.
    categories: Object.fromEntries(
      Object.entries(categories).filter(([, on]) => on !== undefined),
    ),
  };
}

export const start = internalMutation({
  args: {
    cursor: v.optional(v.union(v.string(), v.null())),
    batchSize: v.optional(v.number()),
  },
  handler: async (ctx, { cursor, batchSize }) => {
    const page = await ctx.db.query("users").paginate({
      cursor: cursor ?? null,
      numItems: Math.min(batchSize ?? 100, 200),
    });
    let migrated = 0;
    let cleared = 0;
    for (const user of page.page) {
      const old: Doc<"users"> & LegacySettings = user;
      const hasOld = Object.keys(CLEARED).some((column) => column in old);
      if (!user.isDeleted && !(await getPreferencesRow(ctx, user._id))) {
        if (hasOld || (await activeDevices(ctx, user._id)).length > 0) {
          await savePreferences(ctx, user._id, toUpdate(old));
          migrated++;
        }
      }
      if (hasOld) {
        await ctx.db.patch(user._id, CLEARED as Partial<Doc<"users">>);
        cleared++;
      }
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.notificationMigrations.start, {
        cursor: page.continueCursor,
        batchSize,
      });
    }
    return { migrated, cleared, isDone: page.isDone };
  },
});

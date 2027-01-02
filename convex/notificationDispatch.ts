import { v } from "convex/values";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { finishDelivery } from "./notificationDelivery";
import {
  activeDevices,
  createNotification,
  getPreferencesRow,
  scheduleColumns,
  wasNotified,
} from "./notificationModel";
import { NOTIFICATION_SOURCES } from "./notificationSources";
import { composeMessage, type Reminder } from "../lib/notifications/content";
import {
  dayIn,
  MAX_LATENESS_MS,
  MIN_GAP_MS,
  reminderExpiry,
  streakJoinsDaily,
} from "../lib/notifications/schedule";
import { logger } from "../lib/logger";

/*
 * The one job behind every automated notification. Each user's row says when
 * they are next due, so a run reads only the users whose time has come.
 */

/** Small, so the reads of a whole batch stay well inside one transaction. */
const BATCH = 10;
const RECOVER_BATCH = 50;
/** Long enough that a delivery this old has died rather than being slow. */
const STUCK_MS = 15 * 60_000;
const PRUNE_BATCH = 500;
const DAY_MS = 24 * 60 * 60_000;
const METRICS_RETENTION_MS = 30 * DAY_MS;
const INBOX_RETENTION_MS = 90 * DAY_MS;

const outcomeValidator = v.union(
  v.literal("sent"),
  v.literal("already_sent"),
  v.literal("nothing_to_say"),
  v.literal("too_late"),
  v.literal("too_soon"),
  v.literal("no_device"),
  v.literal("no_account"),
);

/** Finds the users who are due and queues at most one notification for each. */
export const dispatchDue = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    await recoverStuck(ctx, now);

    const due = await ctx.db
      .query("notificationPreferences")
      .withIndex("by_next_run", (q) => q.gt("nextRunAt", 0).lte("nextRunAt", now))
      .take(BATCH);
    if (due.length === 0) return { eligible: 0, sent: 0 };

    const notificationIds: Id<"notifications">[] = [];
    const outcomes: Record<string, number> = {};
    for (const row of due) {
      let outcome = "error";
      try {
        // A nested mutation rolls back on its own, so one account that fails
        // can't hold back the rest.
        const result: { outcome: string; notificationId: Id<"notifications"> | null } =
          await ctx.runMutation(internal.notificationDispatch.processUser, {
            userId: row.userId,
          });
        outcome = result.outcome;
        if (result.notificationId) notificationIds.push(result.notificationId);
      } catch (error) {
        logger.error("notifications.process_failed", {
          userId: row.userId,
          slot: row.nextSlot,
          error: String(error),
        });
        await skipFailedSlot(ctx, row, now);
      }
      outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
    }

    if (notificationIds.length > 0) {
      await ctx.scheduler.runAfter(0, internal.pushNodeActions.deliver, { notificationIds });
    }
    const { sent = 0, already_sent = 0, nothing_to_say = 0, ...other } = outcomes;
    await ctx.db.insert("reminderRunMetrics", {
      type: "notification_dispatch",
      runAt: now,
      eligible: due.length,
      sent,
      skippedDedup: already_sent,
      skippedPracticedToday: nothing_to_say,
      metadata: {
        ...other,
        latenessSeconds: Math.round(
          Math.max(...due.map((row) => now - (row.nextRunAt ?? now))) / 1000,
        ),
      },
    });
    if (due.length === BATCH) {
      await ctx.scheduler.runAfter(0, internal.notificationDispatch.dispatchDue, {});
    }
    return { eligible: due.length, sent };
  },
});

/**
 * Moves a failed row on, or every later run would pick it up first. If its own
 * settings are what's broken, it stays unscheduled until the user saves them.
 */
async function skipFailedSlot(
  ctx: MutationCtx,
  row: Doc<"notificationPreferences">,
  now: number,
) {
  let next: ReturnType<typeof scheduleColumns> = { nextRunAt: undefined, nextSlot: undefined };
  try {
    next = scheduleColumns(row, true, now);
  } catch (error) {
    logger.error("notifications.unscheduled", { userId: row.userId, error: String(error) });
  }
  await ctx.db.patch(row._id, next);
}

/** Decides what, if anything, one user should hear in the slot that is due. */
export const processUser = internalMutation({
  args: { userId: v.id("users") },
  returns: v.object({
    outcome: outcomeValidator,
    notificationId: v.union(v.id("notifications"), v.null()),
  }),
  handler: async (ctx, { userId }) => {
    const skip = (
      outcome: "already_sent" | "nothing_to_say" | "too_late" | "too_soon" | "no_device" | "no_account",
    ) => ({ outcome, notificationId: null });

    const now = Date.now();
    const row = await getPreferencesRow(ctx, userId);
    if (!row?.nextRunAt || !row.nextSlot || row.nextRunAt > now) return skip("already_sent");

    const user = await ctx.db.get(userId);
    const hasDevice = (await activeDevices(ctx, userId)).length > 0;
    const reachable = hasDevice && user !== null && !user.isDeleted;
    await ctx.db.patch(row._id, scheduleColumns(row, reachable, now));
    if (!user || user.isDeleted) return skip("no_account");
    if (!hasDevice) return skip("no_device");
    if (now - row.nextRunAt > MAX_LATENESS_MS) return skip("too_late");

    const slot = row.nextSlot;
    const day = dayIn(now, row.timeZone);
    // The local date is the key, so changing the time or flying west can't
    // bring a second notification on the same day.
    const dedupeKey = `${slot}:${day.key}`;
    if (await wasNotified(ctx, userId, dedupeKey)) return skip("already_sent");
    if (row.lastAutomatedAt && now - row.lastAutomatedAt < MIN_GAP_MS) return skip("too_soon");

    const joined = slot === "daily" && streakJoinsDaily(row.time);
    const reminders: Reminder[] = [];
    for (const source of NOTIFICATION_SOURCES) {
      if (!row.categories[source.category]) continue;
      if (source.slot !== slot && !(joined && source.slot === "streak")) continue;
      const reminder = await source.evaluate({ ctx, user, preferences: row, now, day });
      if (reminder) reminders.push(reminder);
    }
    const message = composeMessage(reminders);
    if (!message) return skip("nothing_to_say");

    const notificationId = await createNotification(
      ctx,
      userId,
      { ...message, dedupeKey, expiresAt: reminderExpiry(now, day) },
      true,
    );
    await ctx.db.patch(row._id, { lastAutomatedAt: now });
    return { outcome: "sent" as const, notificationId };
  },
});

/**
 * Actions run at most once, so a crashed one leaves its notifications behind.
 * Unclaimed ones are safe to hand out again. Claimed ones may have reached the
 * user, so they are closed rather than sent twice.
 */
async function recoverStuck(ctx: MutationCtx, now: number) {
  const stuck = (status: "queued" | "sending") =>
    ctx.db
      .query("notifications")
      .withIndex("by_status", (q) => q.eq("status", status).lt("statusAt", now - STUCK_MS))
      .take(RECOVER_BATCH);

  const interrupted = await stuck("sending");
  for (const row of interrupted) await finishDelivery(ctx, row, "Delivery was interrupted");

  const unclaimed: Id<"notifications">[] = [];
  for (const row of await stuck("queued")) {
    if (row.expiresAt <= now) {
      await finishDelivery(ctx, row, "Expired before delivery");
    } else {
      unclaimed.push(row._id);
      await ctx.db.patch(row._id, { statusAt: now });
    }
  }
  if (unclaimed.length > 0) {
    await ctx.scheduler.runAfter(0, internal.pushNodeActions.deliver, {
      notificationIds: unclaimed,
    });
  }
  if (interrupted.length + unclaimed.length > 0) {
    logger.warn("notifications.recovered", {
      interrupted: interrupted.length,
      requeued: unclaimed.length,
    });
  }
}

/** Deletes run metrics and inbox rows nobody can see any more. */
export const prune = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const metrics = await ctx.db
      .query("reminderRunMetrics")
      .withIndex("by_run_at", (q) => q.lt("runAt", now - METRICS_RETENTION_MS))
      .take(PRUNE_BATCH);
    const notifications = await ctx.db
      .query("notifications")
      .withIndex("by_creation_time", (q) => q.lt("_creationTime", now - INBOX_RETENTION_MS))
      .take(PRUNE_BATCH);
    for (const row of [...metrics, ...notifications]) await ctx.db.delete(row._id);
    if (metrics.length === PRUNE_BATCH || notifications.length === PRUNE_BATCH) {
      await ctx.scheduler.runAfter(0, internal.notificationDispatch.prune, {});
    }
  },
});

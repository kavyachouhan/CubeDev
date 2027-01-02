import { ConvexError } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { isValidTimeZone, nextSlot, parseTime } from "../lib/notifications/schedule";
import {
  DEFAULT_CATEGORIES,
  DEFAULT_TIME,
  DEFAULT_TIME_ZONE,
  type CategorySwitches,
  type NotificationCategory,
  type TimeZoneMode,
} from "../lib/notifications/types";

/*
 * Shared by every function that reads settings or creates a notification.
 * Plain helpers, so they run inside the caller's transaction.
 */

type Ctx = QueryCtx | MutationCtx;
type Preferences = Doc<"notificationPreferences">;

export interface PreferenceSettings {
  time: string;
  timeZone: string;
  timeZoneMode: TimeZoneMode;
  categories: CategorySwitches;
}

export interface PreferenceUpdate {
  time?: string;
  timeZone?: string;
  timeZoneMode?: TimeZoneMode;
  categories?: Partial<CategorySwitches>;
}

export async function getPreferencesRow(
  ctx: Ctx,
  userId: Id<"users">,
): Promise<Preferences | null> {
  return await ctx.db
    .query("notificationPreferences")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
}

const DEFAULT_SETTINGS: PreferenceSettings = {
  time: DEFAULT_TIME,
  timeZone: DEFAULT_TIME_ZONE,
  timeZoneMode: "auto",
  categories: DEFAULT_CATEGORIES,
};

/** The user's settings, or the defaults until they have a row. */
export async function loadSettingsFor(
  ctx: Ctx,
  userId: Id<"users">,
): Promise<{ settings: PreferenceSettings; row: Preferences | null }> {
  const row = await getPreferencesRow(ctx, userId);
  return { settings: row ?? DEFAULT_SETTINGS, row };
}

/** Devices that can receive push. saveSubscription keeps this to MAX_DEVICES. */
export async function activeDevices(
  ctx: Ctx,
  userId: Id<"users">,
): Promise<Doc<"pushSubscriptions">[]> {
  return await ctx.db
    .query("pushSubscriptions")
    .withIndex("by_user_active", (q) => q.eq("userId", userId).eq("isActive", true))
    .take(50);
}

/** The columns that say when the user is next due, from `after` on. */
export function scheduleColumns(
  settings: PreferenceSettings,
  hasDevice: boolean,
  after: number,
): Pick<Preferences, "nextRunAt" | "nextSlot"> {
  const { algorithms, practice, weekly, goals, streak } = settings.categories;
  const next = hasDevice
    ? nextSlot(
        {
          time: settings.time,
          timeZone: settings.timeZone,
          daily: algorithms || practice || weekly || goals,
          streak,
        },
        after,
      )
    : null;
  // Spelled out so a patch clears them when nothing is due.
  return { nextRunAt: next?.at, nextSlot: next?.slot };
}

/** Saves settings (creating the row if needed) and reschedules the user. */
export async function savePreferences(
  ctx: MutationCtx,
  userId: Id<"users">,
  update: PreferenceUpdate,
): Promise<void> {
  if (update.time !== undefined && parseTime(update.time) === null) {
    throw new ConvexError("Pick a valid time");
  }
  if (update.timeZone !== undefined && !isValidTimeZone(update.timeZone)) {
    throw new ConvexError("Pick a valid time zone");
  }

  const { settings, row } = await loadSettingsFor(ctx, userId);
  const next: PreferenceSettings = {
    time: update.time ?? settings.time,
    timeZone: update.timeZone ?? settings.timeZone,
    timeZoneMode: update.timeZoneMode ?? settings.timeZoneMode,
    categories: { ...settings.categories, ...update.categories },
  };
  const now = Date.now();
  const hasDevice = (await activeDevices(ctx, userId)).length > 0;
  const columns = { ...next, ...scheduleColumns(next, hasDevice, now), updatedAt: now };
  if (row) await ctx.db.patch(row._id, columns);
  else await ctx.db.insert("notificationPreferences", { userId, ...columns });
}

/** Call after a user gains or loses a device. */
export async function refreshSchedule(ctx: MutationCtx, userId: Id<"users">): Promise<void> {
  const row = await getPreferencesRow(ctx, userId);
  if (!row) return;
  const hasDevice = (await activeDevices(ctx, userId)).length > 0;
  await ctx.db.patch(row._id, scheduleColumns(row, hasDevice, Date.now()));
}

export type NewNotification = Pick<
  Doc<"notifications">,
  "kind" | "dedupeKey" | "title" | "body" | "url" | "action" | "broadcastId" | "expiresAt"
>;

/**
 * Creates a notification once per dedupeKey: the lookup and the insert share a
 * transaction, so two overlapping runs can't both succeed. Returns null when
 * it exists already. With `push`, the caller must schedule its delivery.
 */
export async function createNotification(
  ctx: MutationCtx,
  userId: Id<"users">,
  notification: NewNotification,
  push: boolean,
): Promise<Id<"notifications"> | null> {
  if (await wasNotified(ctx, userId, notification.dedupeKey)) return null;
  return await ctx.db.insert("notifications", {
    userId,
    ...notification,
    status: push ? "queued" : "inbox",
    statusAt: Date.now(),
    attempts: 0,
  });
}

export async function wasNotified(
  ctx: Ctx,
  userId: Id<"users">,
  dedupeKey: string,
): Promise<boolean> {
  const existing = await ctx.db
    .query("notifications")
    .withIndex("by_user_dedupe", (q) => q.eq("userId", userId).eq("dedupeKey", dedupeKey))
    .first();
  return existing !== null;
}

/** The switch that governs each kind; a test ignores the switches. */
export const KIND_CATEGORY: Record<Doc<"notifications">["kind"], NotificationCategory | null> = {
  algorithm_due: "algorithms",
  daily_practice_reminder: "practice",
  streak_alert: "streak",
  weekly_summary: "weekly",
  goal_progress: "goals",
  admin_broadcast: "announcements",
  test: null,
};

export type BroadcastCount = keyof Doc<"notificationBroadcasts">["counts"];

/** Adds to a broadcast's totals. */
export async function bumpBroadcast(
  ctx: MutationCtx,
  broadcastId: Id<"notificationBroadcasts">,
  delta: Partial<Record<BroadcastCount, number>>,
): Promise<void> {
  const broadcast = await ctx.db.get(broadcastId);
  if (!broadcast) return;
  const counts = { ...broadcast.counts };
  for (const key of Object.keys(delta) as BroadcastCount[]) {
    counts[key] += delta[key] ?? 0;
  }
  await ctx.db.patch(broadcastId, { counts });
}

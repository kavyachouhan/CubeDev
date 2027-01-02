import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { getIdentityUser, requireUser } from "./auth";
import {
  activeDevices,
  bumpBroadcast,
  getPreferencesRow,
  loadSettingsFor,
  savePreferences,
} from "./notificationModel";
import { preferenceUpdateFields } from "./notificationValidators";

/*
 * The signed-in user's notification settings and inbox. Identity always comes
 * from the session, so nobody can name another account.
 */

const INBOX_LIMIT = 50;
const PURGE_BATCH = 200;

export const getPreferences = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const { settings, row } = await loadSettingsFor(ctx, user._id);
    return {
      time: settings.time,
      timeZone: settings.timeZone,
      timeZoneMode: settings.timeZoneMode,
      categories: settings.categories,
      /** False until the account has saved settings. */
      saved: row !== null,
      devices: (await activeDevices(ctx, user._id)).length,
    };
  },
});

export const updatePreferences = mutation({
  args: preferenceUpdateFields,
  handler: async (ctx, update) => {
    const user = await requireUser(ctx);
    await savePreferences(ctx, user._id, update);
  },
});

/**
 * Settings that only ever reached this browser, from when localStorage held
 * them. Anything already saved on the server wins.
 */
export const importDevicePreferences = mutation({
  args: preferenceUpdateFields,
  handler: async (ctx, update) => {
    const user = await requireUser(ctx);
    if (await getPreferencesRow(ctx, user._id)) return;
    await savePreferences(ctx, user._id, update);
  },
});

/** Follows the user's device while the time zone is automatic. */
export const syncTimeZone = mutation({
  args: { timeZone: v.string() },
  handler: async (ctx, { timeZone }) => {
    const user = await requireUser(ctx);
    const { settings } = await loadSettingsFor(ctx, user._id);
    if (settings.timeZoneMode !== "auto" || settings.timeZone === timeZone) return;
    await savePreferences(ctx, user._id, { timeZone });
  },
});

async function recentNotifications(ctx: QueryCtx, userId: Id<"users">) {
  const rows = await ctx.db
    .query("notifications")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .order("desc")
    .take(INBOX_LIMIT);
  return rows.filter((row) => row.dismissedAt === undefined && row.kind !== "test");
}

/** The bell's contents, newest first. Empty when signed out. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const user = await getIdentityUser(ctx);
    if (!user) return [];
    return (await recentNotifications(ctx, user._id)).map((row) => ({
      id: row._id,
      kind: row.kind,
      title: row.title,
      body: row.body,
      url: row.url,
      createdAt: row._creationTime,
      read: row.readAt !== undefined,
    }));
  },
});

async function markRead(
  ctx: MutationCtx,
  row: Doc<"notifications">,
  extra: { clicked?: boolean; dismissed?: boolean } = {},
) {
  const now = Date.now();
  const newlyRead = row.readAt === undefined;
  const newlyClicked = extra.clicked === true && row.clickedAt === undefined;
  const newlyDismissed = extra.dismissed === true && row.dismissedAt === undefined;
  if (!newlyRead && !newlyClicked && !newlyDismissed) return;
  await ctx.db.patch(row._id, {
    readAt: row.readAt ?? now,
    clickedAt: newlyClicked ? now : row.clickedAt,
    dismissedAt: newlyDismissed ? now : row.dismissedAt,
  });
  if (row.broadcastId && (newlyRead || newlyClicked)) {
    await bumpBroadcast(ctx, row.broadcastId, {
      read: newlyRead ? 1 : 0,
      clicked: newlyClicked ? 1 : 0,
    });
  }
  if (newlyClicked) await markLogClicked(ctx, row, now);
}

/** The delivery log is per device; the click is credited to one of them. */
async function markLogClicked(ctx: MutationCtx, row: Doc<"notifications">, now: number) {
  const logs = await ctx.db
    .query("pushNotificationLog")
    .withIndex("by_user_type", (q) => q.eq("userId", row.userId).eq("type", row.kind))
    .order("desc")
    .take(50);
  const log = logs.find((l) => l.notificationId === row._id && l.status === "sent");
  if (log) await ctx.db.patch(log._id, { status: "clicked", clickedAt: now });
}

export const markAllRead = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    for (const row of await recentNotifications(ctx, user._id)) await markRead(ctx, row);
  },
});

export const dismissAll = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    for (const row of await recentNotifications(ctx, user._id)) {
      await markRead(ctx, row, { dismissed: true });
    }
  },
});

async function requireOwnNotification(ctx: MutationCtx, id: Id<"notifications">) {
  const user = await requireUser(ctx);
  const row = await ctx.db.get(id);
  if (!row || row.userId !== user._id) throw new ConvexError("Notification not found");
  return row;
}

export const dismiss = mutation({
  args: { id: v.id("notifications") },
  handler: async (ctx, { id }) => {
    await markRead(ctx, await requireOwnNotification(ctx, id), { dismissed: true });
  },
});

/**
 * Records that a notification was opened. The id comes from a URL, so one that
 * is malformed, deleted or someone else's is ignored rather than an error.
 */
export const recordClick = mutation({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const user = await requireUser(ctx);
    const notificationId = ctx.db.normalizeId("notifications", id);
    const row = notificationId && (await ctx.db.get(notificationId));
    if (row && row.userId === user._id) await markRead(ctx, row, { clicked: true });
  },
});

/** Removes everything notification-related for a deleted account. */
export const purgeUser = internalMutation({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    const preferences = await getPreferencesRow(ctx, userId);
    if (preferences) await ctx.db.delete(preferences._id);
    const devices = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .take(PURGE_BATCH);
    const notifications = await ctx.db
      .query("notifications")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .take(PURGE_BATCH);
    for (const row of [...devices, ...notifications]) await ctx.db.delete(row._id);
    if (devices.length === PURGE_BATCH || notifications.length === PURGE_BATCH) {
      await ctx.scheduler.runAfter(0, internal.notifications.purgeUser, { userId });
    }
  },
});

import { v } from "convex/values";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  activeDevices,
  bumpBroadcast,
  KIND_CATEGORY,
  loadSettingsFor,
  refreshSchedule,
  type BroadcastCount,
} from "./notificationModel";

/*
 * The database half of delivery; pushNodeActions.ts talks to the push
 * services. Claiming moves a notification from `queued` to `sending` in one
 * transaction, so two actions can never send the same one.
 */

const MINUTE_MS = 60_000;
/** Wait before each retry. A notification gets one attempt more than this. */
export const RETRY_DELAYS_MS = [MINUTE_MS, 5 * MINUTE_MS, 30 * MINUTE_MS];
/** Rejected this many times in a row, a device is switched off. */
const MAX_REJECTIONS = 3;

const deviceValidator = v.object({
  subscriptionId: v.id("pushSubscriptions"),
  endpoint: v.string(),
  keys: v.object({ p256dh: v.string(), auth: v.string() }),
});

const jobValidator = v.object({
  notificationId: v.id("notifications"),
  kind: v.string(),
  dedupeKey: v.string(),
  title: v.string(),
  body: v.string(),
  url: v.string(),
  action: v.union(v.string(), v.null()),
  expiresAt: v.number(),
  devices: v.array(deviceValidator),
});

/**
 * - sent: accepted by the push service
 * - retry: a temporary problem (rate limit, server or network error)
 * - gone: the browser unsubscribed
 * - rejected: the push service refuses this subscription
 * - unconfigured: our own keys are missing; not the device's fault
 */
export const pushOutcomeValidator = v.union(
  v.literal("sent"),
  v.literal("retry"),
  v.literal("gone"),
  v.literal("rejected"),
  v.literal("unconfigured"),
);

/** Why a queued notification should no longer go out, or null. */
async function reasonToDrop(
  ctx: MutationCtx,
  row: Doc<"notifications">,
  now: number,
): Promise<string | null> {
  if (row.expiresAt <= now) return "Expired before delivery";
  const user = await ctx.db.get(row.userId);
  if (!user || user.isDeleted) return "Account deleted";
  const category = KIND_CATEGORY[row.kind];
  if (category) {
    const { settings } = await loadSettingsFor(ctx, user._id);
    if (!settings.categories[category]) return "Turned off by the user";
  }
  if (row.broadcastId) {
    const broadcast = await ctx.db.get(row.broadcastId);
    if (!broadcast || broadcast.status === "cancelled") return "Broadcast cancelled";
  }
  return null;
}

/** Takes the notifications that are still worth sending, with their devices. */
export const claim = internalMutation({
  args: { notificationIds: v.array(v.id("notifications")) },
  returns: v.array(jobValidator),
  handler: async (ctx, { notificationIds }) => {
    const now = Date.now();
    const jobs = [];
    for (const id of notificationIds) {
      const row = await ctx.db.get(id);
      if (row?.status !== "queued") continue;

      const drop = await reasonToDrop(ctx, row, now);
      const pending = row.pendingDevices;
      const devices = drop
        ? []
        : (await activeDevices(ctx, row.userId)).filter(
            (device) => !pending || pending.includes(device._id),
          );
      if (devices.length === 0) {
        await finishDelivery(ctx, row, drop ?? "No active device");
        continue;
      }
      await ctx.db.patch(id, { status: "sending", statusAt: now, attempts: row.attempts + 1 });
      jobs.push({
        notificationId: id,
        kind: row.kind,
        dedupeKey: row.dedupeKey,
        title: row.title,
        body: row.body,
        url: row.url,
        action: row.action ?? null,
        expiresAt: row.expiresAt,
        devices: devices.map((device) => ({
          subscriptionId: device._id,
          endpoint: device.endpoint,
          keys: device.keys,
        })),
      });
    }
    return jobs;
  },
});

/** Stores what happened on each device and arranges a retry where it can help. */
export const record = internalMutation({
  args: {
    results: v.array(
      v.object({
        notificationId: v.id("notifications"),
        devices: v.array(
          v.object({
            subscriptionId: v.id("pushSubscriptions"),
            outcome: pushOutcomeValidator,
            error: v.optional(v.string()),
          }),
        ),
      }),
    ),
  },
  handler: async (ctx, { results }) => {
    const now = Date.now();
    for (const { notificationId, devices } of results) {
      const row = await ctx.db.get(notificationId);
      if (row?.status !== "sending") continue;

      let deviceLost = false;
      for (const { subscriptionId, outcome, error } of devices) {
        deviceLost = (await updateDevice(ctx, subscriptionId, outcome, now)) || deviceLost;
        await ctx.db.insert("pushNotificationLog", {
          userId: row.userId,
          subscriptionId,
          notificationId,
          type: row.kind,
          title: row.title,
          body: row.body,
          status: outcome === "sent" ? "sent" : "failed",
          error,
          sentAt: now,
        });
      }
      if (deviceLost) await refreshSchedule(ctx, row.userId);

      const sentAt = row.sentAt ?? (devices.some((d) => d.outcome === "sent") ? now : undefined);
      const error = devices.find((d) => d.outcome !== "sent")?.error;
      const retry = devices.filter((d) => d.outcome === "retry").map((d) => d.subscriptionId);
      const delay = RETRY_DELAYS_MS[row.attempts - 1];
      if (retry.length > 0 && delay !== undefined && now + delay < row.expiresAt) {
        await ctx.db.patch(notificationId, {
          status: "queued",
          statusAt: now + delay,
          pendingDevices: retry,
          sentAt,
          error,
        });
        await ctx.scheduler.runAfter(delay, internal.pushNodeActions.deliver, {
          notificationIds: [notificationId],
        });
      } else {
        await finishDelivery(ctx, { ...row, sentAt }, error);
      }
    }
  },
});

/** Returns whether the device was switched off. */
async function updateDevice(
  ctx: MutationCtx,
  subscriptionId: Id<"pushSubscriptions">,
  outcome: "sent" | "retry" | "gone" | "rejected" | "unconfigured",
  now: number,
): Promise<boolean> {
  const device = await ctx.db.get(subscriptionId);
  if (!device) return false;
  switch (outcome) {
    case "sent":
      await ctx.db.patch(subscriptionId, { lastUsedAt: now, failureCount: 0 });
      return false;
    case "gone":
      await ctx.db.patch(subscriptionId, { isActive: false });
      return true;
    case "rejected": {
      const failureCount = device.failureCount + 1;
      const isActive = failureCount < MAX_REJECTIONS;
      await ctx.db.patch(subscriptionId, { failureCount, isActive });
      return !isActive;
    }
    case "retry":
    case "unconfigured":
      return false;
  }
}

/** Closes a notification: reaching any one device counts as sent. */
export async function finishDelivery(
  ctx: MutationCtx,
  row: Doc<"notifications">,
  error?: string,
): Promise<void> {
  const delivered = row.sentAt !== undefined;
  await ctx.db.patch(row._id, {
    status: delivered ? "sent" : "failed",
    statusAt: Date.now(),
    sentAt: row.sentAt,
    pendingDevices: undefined,
    error: delivered ? undefined : error,
  });
  if (row.broadcastId) {
    const count: BroadcastCount = delivered ? "delivered" : "failed";
    await bumpBroadcast(ctx, row.broadcastId, { [count]: 1 });
  }
}

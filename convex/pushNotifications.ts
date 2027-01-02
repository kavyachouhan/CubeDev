import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireMatchingUser } from "./auth";
import { convexConfig } from "./config";
import {
  activeDevices,
  loadSettingsFor,
  refreshSchedule,
  savePreferences,
} from "./notificationModel";
import { isValidTimeZone } from "../lib/notifications/schedule";
import { MAX_DEVICES } from "../lib/notifications/types";

/*
 * The devices that receive push. What is sent, and when, is decided in
 * notificationDispatch.ts.
 */

const ENDPOINT_MAX = 2048;
const KEY_MAX = 256;
const LABEL_MAX = 500;
const DAY_MS = 24 * 60 * 60_000;

/** The server posts to this address, so it must be a public https host. */
function isPushEndpoint(endpoint: string): boolean {
  if (endpoint.length > ENDPOINT_MAX) return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    // Not a URL at all.
    return false;
  }
  const host = url.hostname;
  const isIpAddress = /^[\d.]+$/.test(host) || host.startsWith("[");
  return url.protocol === "https:" && !url.username && host.includes(".") && !isIpAddress;
}

export const getVapidPublicKey = query({
  args: {},
  handler: async () => convexConfig.vapidPublicKey,
});

/** Adds or refreshes the caller's device and starts their schedule. */
export const saveSubscription = mutation({
  args: {
    userId: v.id("users"),
    endpoint: v.string(),
    keys: v.object({ p256dh: v.string(), auth: v.string() }),
    userAgent: v.optional(v.string()),
    deviceName: v.optional(v.string()),
    timeZone: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireMatchingUser(ctx, args.userId);
    if (
      !isPushEndpoint(args.endpoint) ||
      args.keys.p256dh.length > KEY_MAX ||
      args.keys.auth.length > KEY_MAX
    ) {
      throw new ConvexError("This browser's push subscription isn't valid");
    }

    const now = Date.now();
    const device = {
      userId: user._id,
      keys: args.keys,
      userAgent: args.userAgent?.slice(0, LABEL_MAX),
      deviceName: args.deviceName?.slice(0, LABEL_MAX),
    };
    const existing = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", args.endpoint))
      .first();

    const unchanged =
      existing?.isActive === true &&
      existing.userId === user._id &&
      existing.keys.p256dh === args.keys.p256dh &&
      existing.keys.auth === args.keys.auth &&
      existing.failureCount === 0 &&
      now - existing.lastUsedAt < DAY_MS;

    if (existing && !unchanged) {
      await ctx.db.patch(existing._id, {
        ...device,
        lastUsedAt: now,
        isActive: true,
        failureCount: 0,
      });
      // A shared browser now belongs to whoever signed in last.
      if (existing.userId !== user._id) await refreshSchedule(ctx, existing.userId);
    }
    const subscriptionId =
      existing?._id ??
      (await ctx.db.insert("pushSubscriptions", {
        ...device,
        endpoint: args.endpoint,
        createdAt: now,
        lastUsedAt: now,
        isActive: true,
        failureCount: 0,
      }));

    const { settings, row } = await loadSettingsFor(ctx, user._id);
    const followDevice =
      settings.timeZoneMode === "auto" &&
      args.timeZone !== undefined &&
      args.timeZone !== settings.timeZone &&
      isValidTimeZone(args.timeZone);
    if (unchanged && row && !followDevice) return subscriptionId;

    const surplus = (await activeDevices(ctx, user._id))
      .filter((d) => d._id !== subscriptionId)
      .sort((a, b) => b.lastUsedAt - a.lastUsedAt)
      .slice(MAX_DEVICES - 1);
    for (const old of surplus) await ctx.db.patch(old._id, { isActive: false });

    await savePreferences(ctx, user._id, followDevice ? { timeZone: args.timeZone } : {});
    return subscriptionId;
  },
});

/** Stops push on the device with this endpoint. */
export const removeSubscription = mutation({
  args: { endpoint: v.string() },
  handler: async (ctx, { endpoint }) => {
    const subscription = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", endpoint))
      .first();
    if (!subscription) return;
    await requireMatchingUser(ctx, subscription.userId);
    await ctx.db.patch(subscription._id, { isActive: false });
    await refreshSchedule(ctx, subscription.userId);
  },
});

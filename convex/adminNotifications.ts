import { v } from "convex/values";
import { query } from "./adminAuth";

/*
 * Delivery monitoring for the admin console. Every read has a limit: the log
 * grows with each push, so nothing here may collect it whole.
 */

const DAY_MS = 24 * 60 * 60_000;
const WINDOW_DAYS = 30;
const TREND_DAYS = 7;
const MAX_LOGS = 4000;
const MAX_DEVICES_READ = 4000;
const SEARCH_DEPTH = 1000;
const MAX_LIST = 200;

/** Opened notifications were delivered too. */
const wasDelivered = (status: string) => status === "sent" || status === "clicked";

const percent = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;

function deviceType(userAgent: string | undefined): string {
  if (!userAgent) return "Unknown";
  if (/Mobile|Android/.test(userAgent)) return "Mobile";
  // Edge and Chrome both mention Chrome, and Chrome mentions Safari.
  if (/Edg/.test(userAgent)) return "Edge";
  if (/Chrome/.test(userAgent)) return "Chrome";
  if (/Firefox/.test(userAgent)) return "Firefox";
  if (/Safari/.test(userAgent)) return "Safari";
  return "Other";
}

/** Pushes over the last 30 days, counted per device. */
export const getNotificationAnalytics = query({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const logs = await ctx.db
      .query("pushNotificationLog")
      .withIndex("by_sent_at", (q) => q.gte("sentAt", now - WINDOW_DAYS * DAY_MS))
      .order("desc")
      .take(MAX_LOGS);
    const devices = await ctx.db.query("pushSubscriptions").order("desc").take(MAX_DEVICES_READ);
    const active = devices.filter((d) => d.isActive);

    const delivered = logs.filter((l) => wasDelivered(l.status)).length;
    const failed = logs.filter((l) => l.status === "failed").length;
    const clicked = logs.filter((l) => l.status === "clicked").length;

    const typeDistribution: Record<string, number> = {};
    for (const log of logs) {
      typeDistribution[log.type] = (typeDistribution[log.type] ?? 0) + 1;
    }
    const byDevice: Record<string, number> = {};
    for (const device of active) {
      const type = deviceType(device.userAgent);
      byDevice[type] = (byDevice[type] ?? 0) + 1;
    }

    const today = new Date(now).setUTCHours(0, 0, 0, 0);
    const dailyTrend = Array.from({ length: TREND_DAYS }, (_, i) => {
      const start = today - (TREND_DAYS - 1 - i) * DAY_MS;
      const ofDay = logs.filter((l) => l.sentAt >= start && l.sentAt < start + DAY_MS);
      return {
        date: new Date(start).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
        sent: ofDay.filter((l) => wasDelivered(l.status)).length,
        failed: ofDay.filter((l) => l.status === "failed").length,
      };
    });

    return {
      windowDays: WINDOW_DAYS,
      /** True when there were more pushes than are counted here. */
      truncated: logs.length === MAX_LOGS,
      summary: {
        total: logs.length,
        delivered,
        failed,
        clicked,
        deliveryRate: percent(delivered, logs.length),
        clickThroughRate: percent(clicked, delivered),
      },
      typeDistribution,
      dailyTrend,
      subscriptions: {
        total: devices.length,
        active: active.length,
        inactive: devices.length - active.length,
        byDevice,
      },
      uniqueUsers: new Set(logs.map((l) => l.userId)).size,
    };
  },
});

/** The latest pushes matching the filters, among the most recent thousand. */
export const getNotificationLogs = query({
  args: {
    limit: v.optional(v.number()),
    status: v.optional(v.string()),
    type: v.optional(v.string()),
    searchQuery: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const recent = await ctx.db
      .query("pushNotificationLog")
      .withIndex("by_sent_at")
      .order("desc")
      .take(SEARCH_DEPTH);
    const search = args.searchQuery?.trim().toLowerCase();
    return recent
      .filter(
        (log) =>
          (!args.status || log.status === args.status) &&
          (!args.type || log.type === args.type) &&
          (!search ||
            log.title.toLowerCase().includes(search) ||
            log.body.toLowerCase().includes(search)),
      )
      .slice(0, Math.min(args.limit ?? 100, MAX_LIST));
  },
});

/** The latest reminder runs that had someone to notify. */
export const getReminderRunMetricsLogs = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, { limit }) =>
    await ctx.db
      .query("reminderRunMetrics")
      .withIndex("by_type_run_at", (q) => q.eq("type", "notification_dispatch"))
      .order("desc")
      .take(Math.min(limit ?? 50, MAX_LIST)),
});

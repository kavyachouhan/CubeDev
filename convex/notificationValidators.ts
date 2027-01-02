import { v } from "convex/values";

/*
 * Convex validators mirroring lib/notifications/types.ts. Shape is enforced
 * here; times, zones, text lengths and links are checked where they are saved.
 */

export const categoriesValidator = v.object({
  algorithms: v.boolean(),
  practice: v.boolean(),
  streak: v.boolean(),
  weekly: v.boolean(),
  goals: v.boolean(),
  announcements: v.boolean(),
});

export const kindValidator = v.union(
  v.literal("algorithm_due"),
  v.literal("daily_practice_reminder"),
  v.literal("streak_alert"),
  v.literal("weekly_summary"),
  v.literal("goal_progress"),
  v.literal("admin_broadcast"),
  v.literal("test"),
);

export const timeZoneModeValidator = v.union(v.literal("auto"), v.literal("manual"));

export const slotValidator = v.union(v.literal("daily"), v.literal("streak"));

/**
 * - inbox: shown in the bell only; there is no device to push to
 * - queued: waiting for its first attempt or a retry
 * - sending: an action has claimed it
 * - sent / failed: finished
 */
export const deliveryStatusValidator = v.union(
  v.literal("inbox"),
  v.literal("queued"),
  v.literal("sending"),
  v.literal("sent"),
  v.literal("failed"),
);

export const audienceValidator = v.union(
  v.object({
    kind: v.union(
      v.literal("everyone"),
      v.literal("trainer"),
      v.literal("coach"),
      v.literal("challenges"),
      v.literal("active"),
      v.literal("inactive"),
    ),
  }),
  v.object({ kind: v.literal("people"), userIds: v.array(v.id("users")) }),
);

export const broadcastStatusValidator = v.union(
  v.literal("draft"),
  v.literal("scheduled"),
  v.literal("sending"),
  v.literal("sent"),
  v.literal("cancelled"),
);

/** What the admin editor sends. */
export const broadcastContentFields = {
  title: v.string(),
  body: v.string(),
  url: v.optional(v.string()),
  audience: audienceValidator,
};

/** Settings a user can change; anything left out stays as it is. */
export const preferenceUpdateFields = {
  time: v.optional(v.string()),
  timeZone: v.optional(v.string()),
  timeZoneMode: v.optional(timeZoneModeValidator),
  categories: v.optional(
    v.object({
      algorithms: v.optional(v.boolean()),
      practice: v.optional(v.boolean()),
      streak: v.optional(v.boolean()),
      weekly: v.optional(v.boolean()),
      goals: v.optional(v.boolean()),
      announcements: v.optional(v.boolean()),
    }),
  ),
};

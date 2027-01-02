import { ConvexError, v, type Infer } from "convex/values";
import {
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, mutation, query } from "./adminAuth";
import { requireAdmin } from "./auth";
import { activeDevices, createNotification, loadSettingsFor } from "./notificationModel";
import { audienceValidator, broadcastContentFields } from "./notificationValidators";
import {
  cleanContent,
  validateContent,
  validateScheduledAt,
  type BroadcastContent,
} from "../lib/notifications/broadcast-validation";
import {
  ACTIVE_WINDOW_MS,
  MAX_PEOPLE,
  PUBLISH_LIMIT,
  TEST_LIMIT,
  TITLE_MAX,
} from "../lib/notifications/types";

/*
 * Announcements written by admins. A broadcast moves draft -> scheduled ->
 * sending -> sent (or cancelled), and only those transitions start or stop
 * anything, so a repeated click or a late job finds nothing to do.
 */

type Audience = Infer<typeof audienceValidator>;
type Broadcast = Doc<"notificationBroadcasts">;

const LIST_LIMIT = 100;
/** Users handled per transaction while sending. */
const FAN_OUT_BATCH = 100;
/** Notifications handed to one delivery action. */
const DELIVERY_BATCH = 20;
const ESTIMATE_BATCH = 200;
const ESTIMATE_MAX_PAGES = 100;
/** Long enough to reach a phone that is off overnight. */
const PUSH_LIFETIME_MS = 24 * 60 * 60_000;
const HOME_URL = "/cube-lab/timer";
const TEST_TTL_MS = 5 * 60_000;
const TEST_LOOKBACK = 50;
/** Names shown for a broadcast in the list. */
const NAMES_IN_LIST = 1;

const NO_COUNTS: Broadcast["counts"] = {
  recipients: 0,
  push: 0,
  delivered: 0,
  failed: 0,
  read: 0,
  clicked: 0,
};

function requireValidContent(content: BroadcastContent): BroadcastContent {
  const error = Object.values(validateContent(content))[0];
  if (error) throw new ConvexError(error);
  return cleanContent(content);
}

async function requireBroadcast(
  ctx: QueryCtx,
  broadcastId: Id<"notificationBroadcasts">,
  ...statuses: Broadcast["status"][]
): Promise<Broadcast> {
  const broadcast = await ctx.db.get(broadcastId);
  if (!broadcast) throw new ConvexError("Broadcast not found");
  if (statuses.length > 0 && !statuses.includes(broadcast.status)) {
    throw new ConvexError(`This broadcast is ${broadcast.status}, so it can't be changed that way`);
  }
  return broadcast;
}

/* ------------------------------------------------------------- audience */

async function isInAudience(
  ctx: QueryCtx,
  audience: Audience,
  user: Doc<"users">,
  now: number,
): Promise<boolean> {
  if (user.isDeleted) return false;
  switch (audience.kind) {
    case "everyone":
      return true;
    case "active":
      return now - user.lastLoginAt < ACTIVE_WINDOW_MS;
    case "inactive":
      return now - user.lastLoginAt >= ACTIVE_WINDOW_MS;
    case "trainer":
      return (
        (await ctx.db
          .query("userAlgorithmProgress")
          .withIndex("by_user", (q) => q.eq("userId", user._id))
          .first()) !== null
      );
    case "coach":
      return (
        (await ctx.db
          .query("coachProfiles")
          .withIndex("by_user", (q) => q.eq("userId", user._id))
          .first()) !== null
      );
    case "challenges":
      return (
        (await ctx.db
          .query("roomParticipants")
          .withIndex("by_user", (q) => q.eq("userId", user._id))
          .first()) !== null
      );
    case "people":
      return audience.userIds.includes(user._id);
  }
}

/** The chosen accounts that still exist. */
async function loadPeople(ctx: QueryCtx, userIds: Id<"users">[]): Promise<Doc<"users">[]> {
  const users = await Promise.all(userIds.map((id) => ctx.db.get(id)));
  return users.flatMap((user) => (user && !user.isDeleted ? [user] : []));
}

/** Checks a list of people and removes repeats. */
function requireValidAudience(audience: Audience): Audience {
  if (audience.kind !== "people") return audience;
  const userIds = [...new Set(audience.userIds)];
  if (userIds.length === 0) throw new ConvexError("Choose at least one person");
  if (userIds.length > MAX_PEOPLE) {
    throw new ConvexError(`Choose at most ${MAX_PEOPLE} people, or send to a group`);
  }
  return { kind: "people", userIds };
}

/** One page of the people in an audience. */
async function audiencePage(
  ctx: QueryCtx,
  audience: Audience,
  cursor: string | null,
  numItems: number,
  now: number,
) {
  if (audience.kind === "people") {
    return { users: await loadPeople(ctx, audience.userIds), isDone: true, cursor: "" };
  }
  const page = await ctx.db.query("users").paginate({ cursor, numItems });
  const users: Doc<"users">[] = [];
  for (const user of page.page) {
    if (await isInAudience(ctx, audience, user, now)) users.push(user);
  }
  return { users, isDone: page.isDone, cursor: page.continueCursor };
}

async function wantsPush(ctx: QueryCtx, user: Doc<"users">): Promise<boolean> {
  if ((await activeDevices(ctx, user._id)).length === 0) return false;
  return (await loadSettingsFor(ctx, user._id)).settings.categories.announcements;
}

export const estimatePage = internalQuery({
  args: {
    audience: audienceValidator,
    cursor: v.union(v.string(), v.null()),
    now: v.number(),
  },
  handler: async (ctx, { audience, cursor, now }) => {
    const page = await audiencePage(ctx, audience, cursor, ESTIMATE_BATCH, now);
    let push = 0;
    for (const user of page.users) if (await wantsPush(ctx, user)) push++;
    return { recipients: page.users.length, push, isDone: page.isDone, cursor: page.cursor };
  },
});

/** How many people a broadcast would reach now, in the bell and by push. */
export const estimateAudience = action({
  args: { audience: audienceValidator },
  handler: async (
    ctx,
    { audience },
  ): Promise<{ recipients: number; push: number; complete: boolean }> => {
    const now = Date.now();
    let recipients = 0;
    let push = 0;
    let cursor: string | null = null;
    for (let i = 0; i < ESTIMATE_MAX_PAGES; i++) {
      const page: { recipients: number; push: number; isDone: boolean; cursor: string } =
        await ctx.runQuery(internal.adminBroadcasts.estimatePage, { audience, cursor, now });
      recipients += page.recipients;
      push += page.push;
      if (page.isDone) return { recipients, push, complete: true };
      cursor = page.cursor;
    }
    return { recipients, push, complete: false };
  },
});

/* -------------------------------------------------------------- reading */

/** Adds the names of hand-picked recipients, up to `limit` of them. */
async function withPeople(ctx: QueryCtx, broadcast: Broadcast, limit?: number) {
  const { audience } = broadcast;
  const people =
    audience.kind === "people" ? await loadPeople(ctx, audience.userIds.slice(0, limit)) : [];
  return {
    ...broadcast,
    people: people.map(({ _id, name, wcaId }) => ({ id: _id, name, wcaId })),
  };
}

/** The latest broadcasts, newest first. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("notificationBroadcasts").order("desc").take(LIST_LIMIT);
    return await Promise.all(rows.map((row) => withPeople(ctx, row, NAMES_IN_LIST)));
  },
});

export const get = query({
  args: { broadcastId: v.string() },
  handler: async (ctx, { broadcastId }) => {
    // From the page's URL, so it may not be an id at all.
    const id = ctx.db.normalizeId("notificationBroadcasts", broadcastId);
    const broadcast = id && (await ctx.db.get(id));
    return broadcast ? await withPeople(ctx, broadcast) : null;
  },
});

/* -------------------------------------------------------------- editing */

export const create = mutation({
  args: { ...broadcastContentFields, requestId: v.string() },
  handler: async (ctx, { requestId, audience, ...content }) => {
    const admin = await requireAdmin(ctx);
    if (!requestId || requestId.length > 64) throw new ConvexError("Invalid request");
    const repeat = await ctx.db
      .query("notificationBroadcasts")
      .withIndex("by_request_id", (q) => q.eq("requestId", requestId))
      .first();
    if (repeat) return repeat._id;
    return await ctx.db.insert("notificationBroadcasts", {
      ...requireValidContent(content),
      audience: requireValidAudience(audience),
      status: "draft",
      requestId,
      createdBy: admin._id,
      updatedAt: Date.now(),
      counts: NO_COUNTS,
    });
  },
});

export const update = mutation({
  args: { broadcastId: v.id("notificationBroadcasts"), ...broadcastContentFields },
  handler: async (ctx, { broadcastId, audience, title, body, url }) => {
    await requireBroadcast(ctx, broadcastId, "draft");
    const content = requireValidContent({ title, body, url });
    await ctx.db.patch(broadcastId, {
      title: content.title,
      body: content.body,
      url: content.url,
      audience: requireValidAudience(audience),
      updatedAt: Date.now(),
    });
  },
});

export const duplicate = mutation({
  args: { broadcastId: v.id("notificationBroadcasts"), requestId: v.string() },
  handler: async (ctx, { broadcastId, requestId }) => {
    const admin = await requireAdmin(ctx);
    const source = await requireBroadcast(ctx, broadcastId);
    return await ctx.db.insert("notificationBroadcasts", {
      title: `${source.title.slice(0, TITLE_MAX - 7)} (copy)`,
      body: source.body,
      url: source.url,
      audience: source.audience,
      status: "draft",
      requestId,
      createdBy: admin._id,
      updatedAt: Date.now(),
      counts: NO_COUNTS,
    });
  },
});

/** Only something nobody received can be deleted; the rest is a record. */
export const remove = mutation({
  args: { broadcastId: v.id("notificationBroadcasts") },
  handler: async (ctx, { broadcastId }) => {
    const broadcast = await requireBroadcast(ctx, broadcastId, "draft", "cancelled");
    if (broadcast.counts.recipients > 0) {
      throw new ConvexError("Some people already received this, so it stays in the list");
    }
    await ctx.db.delete(broadcastId);
  },
});

/** Pushes an admin's draft to their own devices. */
async function sendTestTo(
  ctx: MutationCtx,
  user: Doc<"users">,
  content: { title: string; body: string; url: string },
): Promise<void> {
  if ((await activeDevices(ctx, user._id)).length === 0) {
    throw new ConvexError("Turn on notifications on a device first");
  }
  const now = Date.now();
  const recent = await ctx.db
    .query("notifications")
    .withIndex("by_user", (q) =>
      q.eq("userId", user._id).gt("_creationTime", now - TEST_LIMIT.windowMs),
    )
    .order("desc")
    .take(TEST_LOOKBACK);
  if (recent.filter((row) => row.kind === "test").length >= TEST_LIMIT.count) {
    throw new ConvexError("That's enough tests for now. Try again in a few minutes.");
  }
  const notificationId = await createNotification(
    ctx,
    user._id,
    { kind: "test", dedupeKey: `test:${now}`, ...content, expiresAt: now + TEST_TTL_MS },
    true,
  );
  if (notificationId) {
    await ctx.scheduler.runAfter(0, internal.pushNodeActions.deliver, {
      notificationIds: [notificationId],
    });
  }
}

export const sendTest = mutation({
  args: { title: v.string(), body: v.string(), url: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const content = requireValidContent(args);
    await sendTestTo(ctx, admin, { ...content, url: content.url ?? HOME_URL });
  },
});

/* ----------------------------------------------------------- publishing */

/** Sends a draft now, or at `scheduledAt`. */
export const publish = mutation({
  args: {
    broadcastId: v.id("notificationBroadcasts"),
    scheduledAt: v.optional(v.number()),
  },
  handler: async (ctx, { broadcastId, scheduledAt }) => {
    const broadcast = await requireBroadcast(ctx, broadcastId, "draft");
    requireValidContent(broadcast);
    const { audience } = broadcast;
    if (audience.kind === "people" && (await loadPeople(ctx, audience.userIds)).length === 0) {
      throw new ConvexError("None of these accounts exist any more");
    }
    const now = Date.now();
    if (scheduledAt !== undefined) {
      const error = validateScheduledAt(scheduledAt, now);
      if (error) throw new ConvexError(error);
    }
    const recent = await ctx.db
      .query("notificationBroadcasts")
      .withIndex("by_published", (q) => q.gt("publishedAt", now - PUBLISH_LIMIT.windowMs))
      .take(PUBLISH_LIMIT.count);
    if (recent.length >= PUBLISH_LIMIT.count) {
      throw new ConvexError(`At most ${PUBLISH_LIMIT.count} broadcasts can go out in 24 hours`);
    }

    const scheduledFunctionId = await ctx.scheduler.runAt(
      scheduledAt ?? now,
      internal.adminBroadcasts.start,
      { broadcastId },
    );
    await ctx.db.patch(broadcastId, {
      status: "scheduled",
      scheduledAt: scheduledAt ?? now,
      scheduledFunctionId,
      publishedAt: now,
      updatedAt: now,
    });
  },
});

async function cancelStart(ctx: MutationCtx, broadcast: Broadcast) {
  if (broadcast.scheduledFunctionId) await ctx.scheduler.cancel(broadcast.scheduledFunctionId);
}

/** Takes a scheduled broadcast back to edit it. */
export const unschedule = mutation({
  args: { broadcastId: v.id("notificationBroadcasts") },
  handler: async (ctx, { broadcastId }) => {
    const broadcast = await requireBroadcast(ctx, broadcastId, "scheduled");
    await cancelStart(ctx, broadcast);
    await ctx.db.patch(broadcastId, {
      status: "draft",
      scheduledAt: undefined,
      scheduledFunctionId: undefined,
      publishedAt: undefined,
      updatedAt: Date.now(),
    });
  },
});

/**
 * Stops a broadcast. Once sending has begun, the rest of the audience is left
 * out and queued pushes are dropped; what was delivered can't be taken back.
 */
export const cancel = mutation({
  args: { broadcastId: v.id("notificationBroadcasts") },
  handler: async (ctx, { broadcastId }) => {
    const broadcast = await requireBroadcast(ctx, broadcastId, "scheduled", "sending");
    if (broadcast.status === "scheduled") await cancelStart(ctx, broadcast);
    await ctx.db.patch(broadcastId, {
      status: "cancelled",
      scheduledFunctionId: undefined,
      updatedAt: Date.now(),
    });
  },
});

export const start = internalMutation({
  args: { broadcastId: v.id("notificationBroadcasts") },
  handler: async (ctx, { broadcastId }) => {
    const broadcast = await ctx.db.get(broadcastId);
    if (broadcast?.status !== "scheduled") return;
    await ctx.db.patch(broadcastId, {
      status: "sending",
      scheduledFunctionId: undefined,
      updatedAt: Date.now(),
    });
    await ctx.scheduler.runAfter(0, internal.adminBroadcasts.fanOut, {
      broadcastId,
      cursor: null,
    });
  },
});

/** Adds the notification for one page of users, then continues with the next. */
export const fanOut = internalMutation({
  args: {
    broadcastId: v.id("notificationBroadcasts"),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, { broadcastId, cursor }) => {
    const broadcast = await ctx.db.get(broadcastId);
    if (broadcast?.status !== "sending") return;

    const now = Date.now();
    // Measured from the start, so "active" means the same for every page.
    const page = await audiencePage(
      ctx,
      broadcast.audience,
      cursor,
      FAN_OUT_BATCH,
      broadcast.scheduledAt ?? now,
    );
    let recipients = 0;
    const queued: Id<"notifications">[] = [];
    for (const user of page.users) {
      const push = await wantsPush(ctx, user);
      const id = await createNotification(
        ctx,
        user._id,
        {
          kind: "admin_broadcast",
          dedupeKey: `broadcast:${broadcastId}`,
          title: broadcast.title,
          body: broadcast.body,
          url: broadcast.url ?? HOME_URL,
          action: "Open",
          broadcastId,
          expiresAt: now + PUSH_LIFETIME_MS,
        },
        push,
      );
      if (!id) continue;
      recipients++;
      if (push) queued.push(id);
    }
    for (let i = 0; i < queued.length; i += DELIVERY_BATCH) {
      await ctx.scheduler.runAfter(0, internal.pushNodeActions.deliver, {
        notificationIds: queued.slice(i, i + DELIVERY_BATCH),
      });
    }

    await ctx.db.patch(broadcastId, {
      counts: {
        ...broadcast.counts,
        recipients: broadcast.counts.recipients + recipients,
        push: broadcast.counts.push + queued.length,
      },
      ...(page.isDone && { status: "sent" as const, completedAt: now }),
      updatedAt: now,
    });
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.adminBroadcasts.fanOut, {
        broadcastId,
        cursor: page.cursor,
      });
    }
  },
});

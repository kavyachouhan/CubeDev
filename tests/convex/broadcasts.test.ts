import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { adminProfile } from "../fixtures/users";
import { asAdmin, asUser, makeConvex, seedPair, seedUser, type TestConvex } from "../setup/convex";

const push = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("web-push", () => ({
  default: { sendNotification: push.send, setVapidDetails: vi.fn() },
}));

const NOW = Date.parse("2027-01-02T10:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const CONTENT = {
  title: "New trainer",
  body: "Try the new trainer.",
  url: "/cube-lab/timer",
  audience: { kind: "everyone" as const },
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  push.send.mockReset().mockResolvedValue({ statusCode: 201 });
  vi.stubEnv("VAPID_PUBLIC_KEY", "public");
  vi.stubEnv("VAPID_PRIVATE_KEY", "private");
  vi.stubEnv("VAPID_SUBJECT", "mailto:test@cubedev.test");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function setup() {
  const t = makeConvex();
  const users = await seedPair(t);
  const adminId = await seedUser(t, adminProfile);
  return { t, ...users, adminId, admin: asAdmin(t, adminId) };
}

async function addDevice(t: TestConvex, userId: Id<"users">) {
  await asUser(t, userId).mutation(api.pushNotifications.saveSubscription, {
    userId,
    endpoint: `https://push.example/${userId}`,
    keys: { p256dh: "p", auth: "a" },
  });
}

async function flush(t: TestConvex) {
  for (let i = 0; i < 6; i++) {
    vi.advanceTimersByTime(0);
    await t.finishInProgressScheduledFunctions();
  }
}

type Admin = ReturnType<typeof asAdmin>;
let requests = 0;
const draft = (admin: Admin, content: object = {}) =>
  admin.mutation(api.adminBroadcasts.create, {
    ...CONTENT,
    ...content,
    requestId: `request-${++requests}`,
  });

describe("broadcasts", () => {
  it("are for admins only", async () => {
    const { t, userAId, admin } = await setup();
    const broadcastId = await draft(admin);
    const user = asUser(t, userAId, { email: "alice@example.com" });
    const attempts = [
      user.query(api.adminBroadcasts.list, {}),
      user.query(api.adminBroadcasts.get, { broadcastId }),
      user.mutation(api.adminBroadcasts.create, { ...CONTENT, requestId: "x" }),
      user.mutation(api.adminBroadcasts.update, { ...CONTENT, broadcastId }),
      user.mutation(api.adminBroadcasts.publish, { broadcastId }),
      user.mutation(api.adminBroadcasts.cancel, { broadcastId }),
      user.mutation(api.adminBroadcasts.remove, { broadcastId }),
      user.mutation(api.adminBroadcasts.sendTest, { title: "a", body: "b" }),
      user.action(api.adminBroadcasts.estimateAudience, { audience: { kind: "everyone" } }),
      user.query(api.adminNotifications.getNotificationLogs, {}),
      user.query(api.adminNotifications.getNotificationAnalytics, {}),
    ];
    for (const attempt of attempts) await expect(attempt).rejects.toThrow(/Not authorized/);
    await expect(t.query(api.adminBroadcasts.list, {})).rejects.toThrow(/Not authenticated/);
  });

  it("are validated on the server", async () => {
    const { admin } = await setup();
    await expect(draft(admin, { title: " " })).rejects.toThrow(/title/);
    await expect(draft(admin, { body: "x".repeat(301) })).rejects.toThrow(/300/);
    await expect(draft(admin, { url: "https://evil.example" })).rejects.toThrow(/CubeDev/);
    const id = await draft(admin);
    await expect(
      admin.mutation(api.adminBroadcasts.publish, { broadcastId: id, scheduledAt: NOW - 1 }),
    ).rejects.toThrow(/future/);
  });

  it("reach everyone's bell, and push only to those who want it", async () => {
    const { t, userAId, userBId, adminId, admin } = await setup();
    await addDevice(t, userAId);
    await addDevice(t, userBId);
    await asUser(t, userBId).mutation(api.notifications.updatePreferences, {
      categories: { announcements: false },
    });
    expect(
      await admin.action(api.adminBroadcasts.estimateAudience, { audience: { kind: "everyone" } }),
    ).toEqual({ recipients: 3, push: 1, complete: true });

    const broadcastId = await draft(admin);
    await admin.mutation(api.adminBroadcasts.publish, { broadcastId });
    await flush(t);

    expect(push.send).toHaveBeenCalledTimes(1);
    for (const id of [userAId, userBId, adminId]) {
      expect(await asUser(t, id).query(api.notifications.list, {})).toMatchObject([
        { kind: "admin_broadcast", title: CONTENT.title },
      ]);
    }
    const [inA] = await asUser(t, userAId).query(api.notifications.list, {});
    await asUser(t, userAId).mutation(api.notifications.markAllRead, {});
    await asUser(t, userAId).mutation(api.notifications.recordClick, { id: inA.id });
    await asUser(t, userAId).mutation(api.notifications.recordClick, { id: inA.id });
    expect(await admin.query(api.adminBroadcasts.get, { broadcastId })).toMatchObject({
      status: "sent",
      counts: { recipients: 3, push: 1, delivered: 1, failed: 0, read: 1, clicked: 1 },
    });
  });

  it("go out once, however often they are submitted", async () => {
    const { t, userAId, admin } = await setup();
    await addDevice(t, userAId);
    const args = { ...CONTENT, requestId: "same" };
    const first = await admin.mutation(api.adminBroadcasts.create, args);
    expect(await admin.mutation(api.adminBroadcasts.create, args)).toBe(first);
    await admin.mutation(api.adminBroadcasts.publish, { broadcastId: first });
    await expect(
      admin.mutation(api.adminBroadcasts.publish, { broadcastId: first }),
    ).rejects.toThrow(/scheduled/);
    await flush(t);
    // A repeated fan-out page finds everyone already notified.
    await t.run((ctx) => ctx.db.patch(first, { status: "sending" }));
    await t.mutation(internal.adminBroadcasts.fanOut, { broadcastId: first, cursor: null });
    await flush(t);
    expect(push.send).toHaveBeenCalledTimes(1);
    expect((await admin.query(api.adminBroadcasts.get, { broadcastId: first }))?.counts).toMatchObject(
      { recipients: 3, push: 1 },
    );
  });

  it("wait for their time, and can be cancelled or edited before it", async () => {
    const { t, userAId, admin } = await setup();
    await addDevice(t, userAId);
    const [sent, cancelled, edited] = [await draft(admin), await draft(admin), await draft(admin)];
    for (const broadcastId of [sent, cancelled, edited]) {
      await admin.mutation(api.adminBroadcasts.publish, { broadcastId, scheduledAt: NOW + HOUR });
    }
    await expect(
      admin.mutation(api.adminBroadcasts.update, { ...CONTENT, broadcastId: edited }),
    ).rejects.toThrow(/scheduled/);
    await admin.mutation(api.adminBroadcasts.cancel, { broadcastId: cancelled });
    await admin.mutation(api.adminBroadcasts.unschedule, { broadcastId: edited });
    await admin.mutation(api.adminBroadcasts.update, {
      ...CONTENT,
      title: "Edited",
      broadcastId: edited,
    });

    await flush(t);
    expect(push.send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(HOUR + 1);
    await flush(t);
    expect(push.send).toHaveBeenCalledTimes(1);
    const statuses = (await admin.query(api.adminBroadcasts.list, {})).map((b) => b.status);
    expect(statuses.sort()).toEqual(["cancelled", "draft", "sent"]);
  });

  it("stop when cancelled in the middle of sending", async () => {
    const { t, userAId, admin } = await setup();
    await addDevice(t, userAId);
    const broadcastId = await draft(admin);
    await t.run((ctx) => ctx.db.patch(broadcastId, { status: "sending", scheduledAt: NOW }));
    await t.mutation(internal.adminBroadcasts.fanOut, { broadcastId, cursor: null });
    await t.run((ctx) => ctx.db.patch(broadcastId, { status: "sending" }));
    await admin.mutation(api.adminBroadcasts.cancel, { broadcastId });
    await flush(t);
    expect(push.send).not.toHaveBeenCalled();
    await t.mutation(internal.adminBroadcasts.fanOut, { broadcastId, cursor: null });
    const broadcast = await admin.query(api.adminBroadcasts.get, { broadcastId });
    expect(broadcast).toMatchObject({ status: "cancelled", counts: { failed: 1, delivered: 0 } });
    await expect(admin.mutation(api.adminBroadcasts.remove, { broadcastId })).rejects.toThrow(
      /already received/,
    );
  });

  it("reach only the chosen audience", async () => {
    const { t, userAId, userBId, admin } = await setup();
    await t.run(async (ctx) => {
      await ctx.db.patch(userBId, { lastLoginAt: NOW - 40 * DAY });
      await ctx.db.insert("coachProfiles", {
        userId: userAId,
        skillLevel: "beginner",
        primaryEvent: "333",
        goalType: "sub-60",
        targetDate: NOW,
        dailyPracticeMinutes: 10,
        onboardingCompleted: true,
        createdAt: NOW,
        updatedAt: NOW,
      });
      const roomId = await ctx.db.insert("challengeRooms", {
        roomId: "ABC",
        name: "Room",
        event: "333",
        format: "ao5",
        createdBy: userBId,
        status: "active",
        scrambles: [],
        createdAt: NOW,
        expiresAt: NOW,
        participantCount: 1,
        completedCount: 0,
        isPublic: true,
      });
      await ctx.db.insert("roomParticipants", {
        roomId,
        userId: userBId,
        joinedAt: NOW,
        solvesCompleted: 0,
        totalSolves: 5,
        isCompleted: false,
        dnfCount: 0,
      });
    });
    const count = async (audience: (typeof CONTENT)["audience"] | object) =>
      (
        await admin.action(api.adminBroadcasts.estimateAudience, {
          audience: audience as (typeof CONTENT)["audience"],
        })
      ).recipients;
    expect(await count({ kind: "coach" })).toBe(1);
    expect(await count({ kind: "trainer" })).toBe(0);
    expect(await count({ kind: "challenges" })).toBe(1);
    expect(await count({ kind: "active" })).toBe(2);
    expect(await count({ kind: "inactive" })).toBe(1);
  });

  it("reach exactly the people picked, each once", async () => {
    const { t, userAId, userBId, adminId, admin } = await setup();
    const broadcastId = await draft(admin, {
      audience: { kind: "people", userIds: [userAId, userBId, userAId] },
    });
    const saved = await admin.query(api.adminBroadcasts.get, { broadcastId });
    expect(saved?.audience).toEqual({ kind: "people", userIds: [userAId, userBId] });
    expect(saved?.people.map((p) => p.name)).toEqual(["Alice Timer", "Bob Solver"]);

    await admin.mutation(api.adminBroadcasts.publish, { broadcastId });
    await flush(t);
    const inboxes = await Promise.all(
      [userAId, userBId, adminId].map((id) => asUser(t, id).query(api.notifications.list, {})),
    );
    expect(inboxes.map((inbox) => inbox.length)).toEqual([1, 1, 0]);
  });

  it("need someone to go to", async () => {
    const { t, userAId, admin } = await setup();
    await expect(draft(admin, { audience: { kind: "people", userIds: [] } })).rejects.toThrow(
      /at least one/,
    );
    const many = await t.run(async (ctx) => {
      const ids: Id<"users">[] = [];
      for (let i = 0; i < 101; i++) {
        ids.push(
          await ctx.db.insert("users", {
            wcaId: `2020MANY${i}`,
            wcaUserId: 9000 + i,
            name: `User ${i}`,
            countryIso2: "IN",
            createdAt: NOW,
            updatedAt: NOW,
            lastLoginAt: NOW,
          }),
        );
      }
      return ids;
    });
    await expect(draft(admin, { audience: { kind: "people", userIds: many } })).rejects.toThrow(
      /at most 100/,
    );
    const broadcastId = await draft(admin, { audience: { kind: "people", userIds: [userAId] } });
    await t.run((ctx) => ctx.db.patch(userAId, { isDeleted: true }));
    await expect(admin.mutation(api.adminBroadcasts.publish, { broadcastId })).rejects.toThrow(
      /exist any more/,
    );
  });

  it("can be tried on the admin's own devices, within limits", async () => {
    const { t, adminId, admin } = await setup();
    const test = () => admin.mutation(api.adminBroadcasts.sendTest, { title: "Hi", body: "There" });
    await expect(test()).rejects.toThrow(/Turn on/);
    await addDevice(t, adminId);
    for (let i = 0; i < 5; i++) {
      await test();
      vi.advanceTimersByTime(1000);
      await flush(t);
    }
    await expect(test()).rejects.toThrow(/few minutes/);
    expect(push.send).toHaveBeenCalledTimes(5);
    expect(await admin.query(api.notifications.list, {})).toEqual([]);
  });

  it("are limited to ten a day", async () => {
    const { admin } = await setup();
    for (let i = 0; i < 10; i++) {
      await admin.mutation(api.adminBroadcasts.publish, { broadcastId: await draft(admin) });
    }
    await expect(
      admin.mutation(api.adminBroadcasts.publish, { broadcastId: await draft(admin) }),
    ).rejects.toThrow(/24 hours/);
  });

  it("show up in the delivery numbers", async () => {
    const { t, userAId, admin } = await setup();
    await addDevice(t, userAId);
    await admin.mutation(api.adminBroadcasts.publish, { broadcastId: await draft(admin) });
    await flush(t);
    expect(await admin.query(api.adminNotifications.getNotificationAnalytics, {})).toMatchObject({
      summary: { total: 1, delivered: 1, failed: 0, deliveryRate: 100 },
      typeDistribution: { admin_broadcast: 1 },
      uniqueUsers: 1,
    });
    expect(
      await admin.query(api.adminNotifications.getNotificationLogs, { searchQuery: "TRAINER" }),
    ).toHaveLength(1);
    expect(
      await admin.query(api.adminNotifications.getNotificationLogs, { status: "failed" }),
    ).toHaveLength(0);
  });
});

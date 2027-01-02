import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convexTest } from "convex-test";
import { defineSchema } from "convex/server";
import { api, internal } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import schema from "../../convex/schema";
import { modules } from "../../convex/test.setup";
import { asUser, makeConvex, seedPair, type TestConvex } from "../setup/convex";

const push = vi.hoisted(() => ({ send: vi.fn(), setVapidDetails: vi.fn() }));
vi.mock("web-push", () => ({
  default: { sendNotification: push.send, setVapidDetails: push.setVapidDetails },
}));

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ZONE = "Asia/Kolkata";
/** Saturday 2027-01-02, 09:00 in India. The default time, 19:00, is 13:30 UTC. */
const MORNING = Date.parse("2027-01-02T03:30:00Z");
const SEVEN_PM = Date.parse("2027-01-02T13:30:00Z");
const setNow = (ms: number) => vi.setSystemTime(ms);

beforeEach(() => {
  vi.useFakeTimers();
  setNow(MORNING);
  push.send.mockReset().mockResolvedValue({ statusCode: 201 });
  vi.stubEnv("VAPID_PUBLIC_KEY", "public");
  vi.stubEnv("VAPID_PRIVATE_KEY", "private");
  vi.stubEnv("VAPID_SUBJECT", "mailto:test@cubedev.test");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function addDevice(t: TestConvex, userId: Id<"users">, name = "a") {
  return await asUser(t, userId).mutation(api.pushNotifications.saveSubscription, {
    userId,
    endpoint: `https://push.example/${userId}/${name}`,
    keys: { p256dh: "p", auth: "a" },
    timeZone: ZONE,
  });
}

/** Runs the sweep and any deliveries that are due now, but no later retries. */
async function dispatch(t: TestConvex) {
  const result = await t.mutation(internal.notificationDispatch.dispatchDue, {});
  await flush(t);
  return result;
}

async function flush(t: TestConvex) {
  for (let i = 0; i < 5; i++) {
    vi.advanceTimersByTime(0);
    await t.finishInProgressScheduledFunctions();
  }
}

async function advance(t: TestConvex, ms: number) {
  vi.advanceTimersByTime(ms);
  await flush(t);
}

const notificationsOf = (t: TestConvex, userId: Id<"users">) =>
  t.run((ctx) =>
    ctx.db
      .query("notifications")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect(),
  );
const preferencesOf = (t: TestConvex, userId: Id<"users">) =>
  t.run((ctx) =>
    ctx.db
      .query("notificationPreferences")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique(),
  );

async function addJournal(t: TestConvex, userId: Id<"users">, entryDates: number[], extra = {}) {
  await t.run(async (ctx) => {
    const profileId = await ctx.db.insert("coachProfiles", {
      userId,
      skillLevel: "intermediate",
      primaryEvent: "333",
      goalType: "sub-20",
      currentAverage: 30_000,
      targetDate: MORNING + 90 * DAY,
      dailyPracticeMinutes: 30,
      onboardingCompleted: true,
      createdAt: MORNING,
      updatedAt: MORNING,
    });
    for (const entryDate of entryDates) {
      await ctx.db.insert("coachJournalEntries", {
        userId,
        profileId,
        entryDate,
        mood: "good",
        createdAt: entryDate,
        updatedAt: entryDate,
        ...extra,
      });
    }
  });
}

async function addSolve(t: TestConvex, userId: Id<"users">, solveDate: number) {
  await t.run(async (ctx) => {
    const sessionId = await ctx.db.insert("sessions", {
      userId,
      name: "Main",
      event: "333",
      createdAt: solveDate,
      updatedAt: solveDate,
      isActive: true,
      solveCount: 1,
    });
    await ctx.db.insert("solves", {
      userId,
      sessionId,
      event: "333",
      scramble: "R U",
      time: 15_000,
      penalty: "none",
      finalTime: 15_000,
      solveDate,
      createdAt: solveDate,
    });
  });
}

async function addDueAlgorithm(t: TestConvex, userId: Id<"users">, dueAt: number) {
  await t.run(async (ctx) => {
    const setId = await ctx.db.insert("algorithmSets", {
      name: "PLL",
      slug: "pll",
      category: "CFOP",
      description: "PLL",
      caseCount: 1,
      difficulty: "intermediate",
      order: 1,
      isPublished: true,
      createdAt: MORNING,
    });
    const caseId = await ctx.db.insert("algorithmCases", {
      setId,
      caseName: "T Perm",
      setupMoves: "R U",
      recognition: [],
      difficulty: 3,
      frequency: 3,
      order: 1,
      createdAt: MORNING,
    });
    await ctx.db.insert("userAlgorithmProgress", {
      userId,
      caseId,
      setId,
      learningStage: "reviewing",
      interval: 1,
      nextReviewDate: dueAt,
      reviewCount: 3,
      lapseCount: 0,
      recognitionTimes: [],
      executionTimes: [],
      accuracyRate: 100,
      firstLearnedAt: dueAt - 5 * DAY,
      lastReviewedAt: dueAt - DAY,
      createdAt: dueAt - 5 * DAY,
    });
  });
}

describe("automated notifications", () => {
  it("sends one combined push at the user's own time", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    await addDevice(t, userAId);
    await addDueAlgorithm(t, userAId, MORNING);

    await dispatch(t);
    expect(push.send).not.toHaveBeenCalled();

    setNow(SEVEN_PM);
    await dispatch(t);
    expect(push.send).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(push.send.mock.calls[0][1]);
    expect(payload.title).toBe("Time to practice");
    expect(payload.body).toContain("1 algorithm is due for review");
    expect(payload.url).toMatch(/practice\?mode=due&nid=/);
    // Not delivered to a phone that only comes on the next morning.
    expect(push.send.mock.calls[0][2].TTL).toBeLessThanOrEqual(4 * 3600);
    expect((await notificationsOf(t, userAId))[0].status).toBe("sent");
  });

  it("sends nothing more that day, however often the job runs", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    await addDevice(t, userAId);
    for (let at = SEVEN_PM; at < SEVEN_PM + 10 * HOUR; at += 30 * MINUTE) {
      setNow(at);
      await dispatch(t);
    }
    expect(push.send).toHaveBeenCalledTimes(1);
    setNow(SEVEN_PM + DAY);
    await dispatch(t);
    expect(push.send).toHaveBeenCalledTimes(2);
  });

  it("creates one notification when a user is processed twice for the same slot", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    await addDevice(t, userAId);
    setNow(SEVEN_PM);
    const row = await preferencesOf(t, userAId);
    await t.mutation(internal.notificationDispatch.processUser, { userId: userAId });
    await t.run((ctx) =>
      ctx.db.patch(row!._id, { nextRunAt: SEVEN_PM, nextSlot: "daily", lastAutomatedAt: 0 }),
    );
    const second = await t.mutation(internal.notificationDispatch.processUser, {
      userId: userAId,
    });
    expect(second.outcome).toBe("already_sent");
    expect(await notificationsOf(t, userAId)).toHaveLength(1);
  });

  it("doesn't repeat after the time or zone changes the same day", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    await addDevice(t, userAId);
    const user = asUser(t, userAId);
    await user.mutation(api.notifications.updatePreferences, {
      time: "10:00",
      categories: { streak: false },
    });
    setNow(Date.parse("2027-01-02T04:30:00Z"));
    await dispatch(t);
    expect(push.send).toHaveBeenCalledTimes(1);

    await user.mutation(api.notifications.updatePreferences, { time: "20:00" });
    setNow(Date.parse("2027-01-02T14:30:00Z"));
    await dispatch(t);
    // 20:00 on the same date again, now in London.
    await user.mutation(api.notifications.updatePreferences, {
      timeZone: "Europe/London",
      timeZoneMode: "manual",
    });
    setNow(Date.parse("2027-01-02T20:00:00Z"));
    await dispatch(t);
    expect(push.send).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a timer solve", (t: TestConvex, id: Id<"users">) => addSolve(t, id, SEVEN_PM - HOUR)],
    ["a journal entry", (t: TestConvex, id: Id<"users">) => addJournal(t, id, [SEVEN_PM - HOUR])],
    [
      "a trainer review",
      (t: TestConvex, userId: Id<"users">) =>
        t.run(async (ctx) => {
          await ctx.db.insert("algorithmDailyStats", {
            userId,
            dayKey: "2027-01-02",
            reviews: 1,
            correct: 1,
            spacedReviews: 0,
            spacedCorrect: 0,
            limitedReviews: 1,
            newLearned: 0,
          });
        }),
    ],
  ])("stays quiet after %s today", async (_name, practice) => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    await addDevice(t, userAId);
    setNow(SEVEN_PM - HOUR);
    await practice(t, userAId);
    setNow(SEVEN_PM);
    await dispatch(t);
    expect(push.send).not.toHaveBeenCalled();
    const metrics = await t.run((ctx) => ctx.db.query("reminderRunMetrics").collect());
    expect(metrics.at(-1)).toMatchObject({ eligible: 1, sent: 0, skippedPracticedToday: 1 });
  });

  it("doesn't count old solves imported today as practice", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    await addDevice(t, userAId);
    await addSolve(t, userAId, MORNING - 30 * DAY);
    setNow(SEVEN_PM);
    await dispatch(t);
    expect(push.send).toHaveBeenCalledTimes(1);
  });

  it("respects each switch, and unschedules when all are off", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    await addDevice(t, userAId);
    await addDueAlgorithm(t, userAId, MORNING);
    const user = asUser(t, userAId);
    await user.mutation(api.notifications.updatePreferences, { categories: { practice: false } });
    setNow(SEVEN_PM);
    await dispatch(t);
    const [only] = await notificationsOf(t, userAId);
    expect(only.kind).toBe("algorithm_due");
    expect(only.body).not.toContain("session");

    await user.mutation(api.notifications.updatePreferences, {
      categories: { algorithms: false, streak: false, weekly: false, goals: false },
    });
    expect((await preferencesOf(t, userAId))?.nextRunAt).toBeUndefined();
  });

  it("alerts about a real streak in the evening, and only until it is logged", async () => {
    const t = makeConvex();
    const { userAId, userBId } = await seedPair(t);
    const eightPm = Date.parse("2027-01-02T14:30:00Z");
    for (const id of [userAId, userBId]) {
      await addDevice(t, id);
      await asUser(t, id).mutation(api.notifications.updatePreferences, { time: "10:00" });
    }
    await addJournal(t, userAId, [1, 2, 3].map((d) => MORNING - d * DAY));
    setNow(Date.parse("2027-01-02T04:30:00Z"));
    await dispatch(t);
    setNow(eightPm);
    await dispatch(t);

    const mine = await notificationsOf(t, userAId);
    expect(mine.map((n) => n.kind)).toEqual(["daily_practice_reminder", "streak_alert"]);
    expect(mine[1].title).toBe("Keep your 3-day streak");
    // No streak, no alert.
    expect((await notificationsOf(t, userBId)).map((n) => n.kind)).toEqual([
      "daily_practice_reminder",
    ]);
  });

  it("puts the streak alert in the daily push for evening times", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    await addDevice(t, userAId);
    await addJournal(t, userAId, [1, 2].map((d) => MORNING - d * DAY));
    setNow(SEVEN_PM);
    await dispatch(t);
    setNow(SEVEN_PM + HOUR);
    await dispatch(t);
    expect((await notificationsOf(t, userAId)).map((n) => n.kind)).toEqual(["streak_alert"]);
  });

  it("sums up the week on Sundays, when there is something to sum up", async () => {
    const t = makeConvex();
    const { userAId, userBId } = await seedPair(t);
    await addDevice(t, userAId);
    await addDevice(t, userBId);
    await addJournal(t, userAId, [SEVEN_PM], { solveCount: 50, practiceMinutes: 90 });
    setNow(SEVEN_PM);
    await dispatch(t);
    setNow(SEVEN_PM + DAY);
    await dispatch(t);
    const summary = (await notificationsOf(t, userAId)).find((n) => n.kind === "weekly_summary");
    expect(summary?.body).toContain("1.5h of practice and 50 solves");
    expect((await notificationsOf(t, userBId)).map((n) => n.kind)).toEqual([
      "daily_practice_reminder",
      "daily_practice_reminder",
    ]);
  });

  it("announces a goal milestone once, and not the one already reached", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    await addDevice(t, userAId);
    await asUser(t, userAId).mutation(api.notifications.updatePreferences, {
      categories: { practice: false, streak: false, weekly: false, algorithms: false },
    });
    // 30s to 20s: an average of 26s is 40% of the way.
    await addJournal(t, userAId, [MORNING], { sessionAverage: 26_000 });
    const setAverage = (sessionAverage: number) =>
      t.run(async (ctx) => {
        for (const e of await ctx.db.query("coachJournalEntries").collect()) {
          await ctx.db.patch(e._id, { sessionAverage });
        }
      });
    const day = async (n: number) => {
      setNow(SEVEN_PM + n * DAY);
      await dispatch(t);
      return (await notificationsOf(t, userAId)).length;
    };
    expect(await day(0)).toBe(0);
    await setAverage(24_500);
    expect(await day(1)).toBe(1);
    await setAverage(26_500);
    expect(await day(2)).toBe(1);
    await setAverage(24_500);
    expect(await day(3)).toBe(1);
    expect((await notificationsOf(t, userAId))[0].body).toContain("50%");
  });

  it("skips a slot missed by hours instead of sending it late", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    await addDevice(t, userAId);
    setNow(SEVEN_PM + 3 * HOUR);
    await dispatch(t);
    expect(push.send).not.toHaveBeenCalled();
    expect((await preferencesOf(t, userAId))?.nextRunAt).toBe(SEVEN_PM + DAY);
  });

  it("carries on when one account fails", async () => {
    const t = makeConvex();
    const { userAId, userBId } = await seedPair(t);
    await addDevice(t, userAId);
    await addDevice(t, userBId);
    const broken = await preferencesOf(t, userAId);
    await t.run((ctx) => ctx.db.patch(broken!._id, { timeZone: "Not/AZone", time: "19:00" }));
    setNow(SEVEN_PM);
    // Its next slot can't be worked out either, and that must not stop the sweep.
    await expect(dispatch(t)).resolves.toMatchObject({ eligible: 2, sent: 1 });
    expect(await notificationsOf(t, userBId)).toHaveLength(1);
    expect((await preferencesOf(t, userAId))?.nextRunAt).toBeUndefined();
  });

  it("works through more users than fit in one batch", async () => {
    const t = makeConvex();
    const ids = await t.run(async (ctx) => {
      const made: Id<"users">[] = [];
      for (let i = 0; i < 25; i++) {
        made.push(
          await ctx.db.insert("users", {
            wcaId: `2020TEST${i}`,
            wcaUserId: 5000 + i,
            name: `User ${i}`,
            countryIso2: "IN",
            createdAt: MORNING,
            updatedAt: MORNING,
            lastLoginAt: MORNING,
          }),
        );
      }
      return made;
    });
    for (const id of ids) await addDevice(t, id);
    setNow(SEVEN_PM);
    await dispatch(t);
    await flush(t);
    expect(push.send).toHaveBeenCalledTimes(25);
  });
});

describe("delivery", () => {
  async function queued(t: TestConvex, devices = ["a"]) {
    const { userAId } = await seedPair(t);
    for (const name of devices) await addDevice(t, userAId, name);
    setNow(SEVEN_PM);
    return userAId;
  }
  const failWith = (statusCode?: number) =>
    Object.assign(new Error("push failed"), statusCode ? { statusCode } : {});

  it("retries only the device that failed", async () => {
    const t = makeConvex();
    const userId = await queued(t, ["good", "flaky"]);
    let failures = 0;
    push.send.mockImplementation(async ({ endpoint }: { endpoint: string }) => {
      if (endpoint.endsWith("flaky") && failures++ === 0) throw failWith(503);
      return { statusCode: 201 };
    });
    await dispatch(t);
    expect(push.send).toHaveBeenCalledTimes(2);
    expect((await notificationsOf(t, userId))[0].status).toBe("queued");

    await advance(t, MINUTE + 1);
    expect(push.send).toHaveBeenCalledTimes(3);
    expect(push.send.mock.calls[2][0].endpoint).toContain("flaky");
    // The same tag and topic, so a copy that did arrive is replaced.
    expect(push.send.mock.calls[2][2].topic).toBe(push.send.mock.calls[0][2].topic);
    expect((await notificationsOf(t, userId))[0]).toMatchObject({ status: "sent", attempts: 2 });
  });

  it("gives up after its retries and keeps the device", async () => {
    const t = makeConvex();
    const userId = await queued(t);
    push.send.mockRejectedValue(failWith());
    await dispatch(t);
    for (const wait of [1, 5, 30, 120]) await advance(t, wait * MINUTE + 1);
    expect(push.send).toHaveBeenCalledTimes(4);
    const [row] = await notificationsOf(t, userId);
    expect(row).toMatchObject({ status: "failed", error: "Couldn't reach the push service" });
    const [device] = await t.run((ctx) => ctx.db.query("pushSubscriptions").collect());
    expect(device).toMatchObject({ isActive: true, failureCount: 0 });
  });

  it("switches off a device that unsubscribed, at once, and stops scheduling", async () => {
    const t = makeConvex();
    const userId = await queued(t);
    push.send.mockRejectedValue(failWith(410));
    await dispatch(t);
    await advance(t, HOUR);
    expect(push.send).toHaveBeenCalledTimes(1);
    const [device] = await t.run((ctx) => ctx.db.query("pushSubscriptions").collect());
    expect(device.isActive).toBe(false);
    expect((await preferencesOf(t, userId))?.nextRunAt).toBeUndefined();
  });

  it("doesn't blame devices when our keys are missing", async () => {
    const t = makeConvex();
    const userId = await queued(t);
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    await dispatch(t);
    expect(push.send).not.toHaveBeenCalled();
    expect((await notificationsOf(t, userId))[0].error).toBe("Push is not configured");
    const [device] = await t.run((ctx) => ctx.db.query("pushSubscriptions").collect());
    expect(device.failureCount).toBe(0);
  });

  it("drops a push whose category was switched off before it left", async () => {
    const t = makeConvex();
    const userId = await queued(t);
    await t.mutation(internal.notificationDispatch.processUser, { userId });
    await asUser(t, userId).mutation(api.notifications.updatePreferences, {
      categories: { practice: false },
    });
    const [row] = await notificationsOf(t, userId);
    await t.action(internal.pushNodeActions.deliver, { notificationIds: [row._id] });
    expect(push.send).not.toHaveBeenCalled();
    expect((await notificationsOf(t, userId))[0].error).toBe("Turned off by the user");
  });

  it("can't be claimed twice", async () => {
    const t = makeConvex();
    const userId = await queued(t);
    await t.mutation(internal.notificationDispatch.processUser, { userId });
    const ids = (await notificationsOf(t, userId)).map((n) => n._id);
    const claim = () =>
      t.mutation(internal.notificationDelivery.claim, { notificationIds: ids });
    expect(await claim()).toHaveLength(1);
    expect(await claim()).toHaveLength(0);
  });

  it("closes an interrupted send without repeating it, and re-sends one never claimed", async () => {
    const t = makeConvex();
    const userId = await queued(t);
    const insert = (dedupeKey: string, status: Doc<"notifications">["status"]) =>
      t.run((ctx) =>
        ctx.db.insert("notifications", {
          userId,
          kind: "daily_practice_reminder",
          dedupeKey,
          title: dedupeKey,
          body: "b",
          url: "/",
          status,
          statusAt: SEVEN_PM - HOUR,
          attempts: 1,
          expiresAt: SEVEN_PM + HOUR,
        }),
      );
    await asUser(t, userId).mutation(api.notifications.updatePreferences, { time: "23:00" });
    await insert("crashed", "sending");
    await insert("lost", "queued");
    await dispatch(t);
    expect(push.send).toHaveBeenCalledTimes(1);
    const rows = await notificationsOf(t, userId);
    expect(rows.find((r) => r.dedupeKey === "crashed")?.status).toBe("failed");
    expect(rows.find((r) => r.dedupeKey === "lost")?.status).toBe("sent");
  });
});

describe("devices", () => {
  it("schedules with the first device and stops with the last", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    await addDevice(t, userAId);
    expect((await preferencesOf(t, userAId))?.nextRunAt).toBe(SEVEN_PM);
    await asUser(t, userAId).mutation(api.pushNotifications.removeSubscription, {
      endpoint: `https://push.example/${userAId}/a`,
    });
    expect((await preferencesOf(t, userAId))?.nextRunAt).toBeUndefined();
  });

  it("moves a shared browser to whoever signed in last", async () => {
    const t = makeConvex();
    const { userAId, userBId } = await seedPair(t);
    for (const userId of [userAId, userBId]) {
      await asUser(t, userId).mutation(api.pushNotifications.saveSubscription, {
        userId,
        endpoint: "https://push.example/shared",
        keys: { p256dh: "p", auth: "a" },
      });
    }
    expect((await preferencesOf(t, userAId))?.nextRunAt).toBeUndefined();
    expect((await preferencesOf(t, userBId))?.nextRunAt).toBeDefined();
  });

  it("keeps at most ten, dropping the least recently used", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    for (let i = 0; i < 12; i++) {
      setNow(MORNING + i * 1000);
      await addDevice(t, userAId, String(i));
    }
    const active = await t.run((ctx) =>
      ctx.db
        .query("pushSubscriptions")
        .withIndex("by_user_active", (q) => q.eq("userId", userAId).eq("isActive", true))
        .collect(),
    );
    expect(active).toHaveLength(10);
    expect(active.some((d) => d.endpoint.endsWith("/0"))).toBe(false);
  });

  it("refuses endpoints the server shouldn't call", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    for (const endpoint of [
      "http://push.example/a",
      "https://localhost/a",
      "https://10.0.0.1/a",
      "https://[::1]/a",
      "nonsense",
    ]) {
      await expect(
        asUser(t, userAId).mutation(api.pushNotifications.saveSubscription, {
          userId: userAId,
          endpoint,
          keys: { p256dh: "p", auth: "a" },
        }),
      ).rejects.toThrow(/isn't valid/);
    }
  });
});

describe("preferences", () => {
  it("rejects bad times and zones", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    const user = asUser(t, userAId);
    await expect(
      user.mutation(api.notifications.updatePreferences, { time: "25:00" }),
    ).rejects.toThrow(/valid time/);
    await expect(
      user.mutation(api.notifications.updatePreferences, { timeZone: "Nope" }),
    ).rejects.toThrow(/valid time zone/);
  });

  it("follows the device's zone until one is chosen", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    await addDevice(t, userAId);
    const user = asUser(t, userAId);
    await user.mutation(api.notifications.syncTimeZone, { timeZone: "Europe/London" });
    expect(await preferencesOf(t, userAId)).toMatchObject({
      timeZone: "Europe/London",
      nextRunAt: Date.parse("2027-01-02T19:00:00Z"),
    });
    await user.mutation(api.notifications.updatePreferences, { timeZoneMode: "manual" });
    await user.mutation(api.notifications.syncTimeZone, { timeZone: ZONE });
    expect((await preferencesOf(t, userAId))?.timeZone).toBe("Europe/London");
  });

  it("imports this browser's settings only when the server has none", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    const user = asUser(t, userAId);
    await user.mutation(api.notifications.importDevicePreferences, { time: "08:00" });
    await user.mutation(api.notifications.importDevicePreferences, { time: "09:00" });
    expect((await user.query(api.notifications.getPreferences, {})).time).toBe("08:00");
  });

  it("removes everything with the account", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    await addDevice(t, userAId);
    setNow(SEVEN_PM);
    await dispatch(t);
    await asUser(t, userAId).mutation(api.users.deleteUserAccount, { userId: userAId });
    await flush(t);
    expect(await preferencesOf(t, userAId)).toBeNull();
    expect(await notificationsOf(t, userAId)).toEqual([]);
    expect(await t.run((ctx) => ctx.db.query("pushSubscriptions").collect())).toEqual([]);
  });
});

describe("inbox", () => {
  it("reads, opens and dismisses only the caller's notifications", async () => {
    const t = makeConvex();
    const { userAId, userBId } = await seedPair(t);
    await addDevice(t, userAId);
    setNow(SEVEN_PM);
    await dispatch(t);
    const mine = asUser(t, userAId);
    const theirs = asUser(t, userBId);
    const [item] = await mine.query(api.notifications.list, {});
    expect(item.read).toBe(false);
    expect(await theirs.query(api.notifications.list, {})).toEqual([]);

    await expect(theirs.mutation(api.notifications.dismiss, { id: item.id })).rejects.toThrow(
      /not found/,
    );
    await theirs.mutation(api.notifications.recordClick, { id: item.id });
    expect((await mine.query(api.notifications.list, {}))[0].read).toBe(false);

    await mine.mutation(api.notifications.recordClick, { id: item.id });
    await mine.mutation(api.notifications.recordClick, { id: "not-an-id" });
    expect((await mine.query(api.notifications.list, {}))[0].read).toBe(true);
    const logs = await t.run((ctx) => ctx.db.query("pushNotificationLog").collect());
    expect(logs.map((l) => l.status)).toEqual(["clicked"]);

    await mine.mutation(api.notifications.dismissAll, {});
    expect(await mine.query(api.notifications.list, {})).toEqual([]);
  });

  it("needs a sign-in", async () => {
    const t = makeConvex();
    expect(await t.query(api.notifications.list, {})).toEqual([]);
    await expect(t.query(api.notifications.getPreferences, {})).rejects.toThrow();
    await expect(t.mutation(api.notifications.markAllRead, {})).rejects.toThrow();
  });
});

describe("migration", () => {
  /** A deployment in the middle of the move: old columns stored, checks off. */
  const makeLegacyConvex = () =>
    convexTest(defineSchema(schema.tables, { schemaValidation: false }), modules) as TestConvex;
  const setLegacy = (t: TestConvex, userId: Id<"users">, columns: Record<string, unknown>) =>
    t.run((ctx) => ctx.db.patch(userId, columns as Partial<Doc<"users">>));
  const userOf = (t: TestConvex, userId: Id<"users">) => t.run((ctx) => ctx.db.get(userId));

  it("copies every old setting, clears the old columns and schedules from now on", async () => {
    const t = makeLegacyConvex();
    const { userAId, userBId } = await seedPair(t);
    await setLegacy(t, userAId, {
      algorithmReminders: false,
      coachingDailyPracticeReminder: true,
      coachingDailyPracticeTime: "06:30",
      coachingStreakAlerts: false,
      coachingWeeklySummary: false,
      coachingGoalProgressUpdates: true,
      notificationTimeZone: ZONE,
    });
    await t.run((ctx) =>
      ctx.db.insert("pushSubscriptions", {
        userId: userAId,
        endpoint: "https://push.example/old",
        keys: { p256dh: "p", auth: "a" },
        createdAt: 0,
        lastUsedAt: 0,
        isActive: true,
        failureCount: 0,
      }),
    );
    const first = await t.mutation(internal.notificationMigrations.start, {});
    expect(first).toEqual({ migrated: 1, cleared: 1, isDone: true });
    expect(await preferencesOf(t, userAId)).toMatchObject({
      time: "06:30",
      timeZone: ZONE,
      timeZoneMode: "auto",
      categories: {
        algorithms: false,
        practice: true,
        streak: false,
        weekly: false,
        goals: true,
        announcements: true,
      },
      // 06:30 has passed today.
      nextRunAt: Date.parse("2027-01-03T01:00:00Z"),
    });
    const user = await userOf(t, userAId);
    expect(Object.keys(user ?? {}).filter((key) => /coaching|Reminders|TimeZone/.test(key))).toEqual([]);
    expect(user?.name).toBe("Alice Timer");
    // Someone who never used notifications gets no row.
    expect(await preferencesOf(t, userBId)).toBeNull();
    expect(await t.mutation(internal.notificationMigrations.start, {})).toMatchObject({
      migrated: 0,
      cleared: 0,
    });
  });

  it("keeps newer settings and still clears the old columns", async () => {
    const t = makeLegacyConvex();
    const { userAId } = await seedPair(t);
    await asUser(t, userAId).mutation(api.notifications.updatePreferences, { time: "21:00" });
    await setLegacy(t, userAId, { coachingDailyPracticeTime: "06:30" });
    await t.mutation(internal.notificationMigrations.start, {});
    expect((await preferencesOf(t, userAId))?.time).toBe("21:00");
    expect(await userOf(t, userAId)).not.toHaveProperty("coachingDailyPracticeTime");
  });

  it("uses the defaults for values that were never valid", async () => {
    const t = makeLegacyConvex();
    const { userAId } = await seedPair(t);
    await setLegacy(t, userAId, { coachingDailyPracticeTime: "7pm", notificationTimeZone: "???" });
    await t.mutation(internal.notificationMigrations.start, {});
    expect(await preferencesOf(t, userAId)).toMatchObject({
      time: "19:00",
      timeZone: "UTC",
      categories: { algorithms: true, weekly: true },
    });
  });
});

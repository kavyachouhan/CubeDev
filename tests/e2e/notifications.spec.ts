import { expect, test, type Page } from "@playwright/test";
import { createSessionToken, SESSION_COOKIE } from "../../lib/session";
import { applyTestEnv, TEST_ADMIN_EMAIL } from "../setup/env";
import { installFakeConvex } from "../setup/fake-convex";

applyTestEnv();

// The worker would answer page requests before the fake backend sees them.
test.use({ serviceWorkers: "block", timezoneId: "Asia/Kolkata" });

const USER_ID = "e2e-notifications-user";
const PEOPLE = [
  { _id: "u1", name: "Alice Timer", wcaId: "2018TEST01" },
  { _id: "u2", name: "Bea Solver", wcaId: "2019TEST02" },
  { _id: "u3", name: "Cara Cube", wcaId: "2020TEST03" },
];

async function signIn(page: Page, email = "alice@example.com") {
  const token = await createSessionToken({ userId: USER_ID, wcaId: "2018TEST01", email });
  await page
    .context()
    .addCookies([{ name: SESSION_COOKIE, value: token, url: "http://127.0.0.1:3000" }]);
  await page.addInitScript(
    ([userId, userEmail]) => {
      localStorage.setItem(
        "wca_user",
        JSON.stringify({
          convexId: userId,
          name: "Alice",
          wcaId: "2018TEST01",
          email: userEmail,
          loginTime: Date.now(),
        }),
      );
    },
    [USER_ID, email],
  );
}

function makePreferences() {
  return {
    time: "19:00",
    timeZone: "Asia/Kolkata",
    timeZoneMode: "auto",
    categories: {
      algorithms: true,
      practice: true,
      streak: true,
      weekly: true,
      goals: true,
      announcements: true,
    },
    saved: true,
    devices: 1,
  };
}

test.describe("notification settings", () => {
  test("one time and one switch per category, saved to the account", async ({ page }) => {
    const preferences = makePreferences();
    const convex = await installFakeConvex(page, {
      queries: { "notifications:getPreferences": () => preferences },
      writes: {
        "notifications:updatePreferences": (update) => {
          Object.assign(preferences.categories, update.categories);
          const { categories: _, ...rest } = update;
          Object.assign(preferences, rest);
        },
      },
    });
    await signIn(page);
    await page.goto("/me");

    const streak = page.getByRole("switch", { name: "Streak Alerts" });
    await expect(streak).toBeChecked({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: /send.*test/i })).toHaveCount(0);
    for (const name of ["Algorithm Reviews", "Practice Reminders", "Weekly Summary", "Goal Progress", "Announcements"]) {
      await expect(page.getByRole("switch", { name })).toBeChecked();
    }

    await streak.click();
    await expect(streak).not.toBeChecked();
    expect(convex.argsOf("notifications:updatePreferences")).toEqual([
      { categories: { streak: false } },
    ]);

    await page.getByRole("button", { name: /^Time Zone/ }).click();
    await page.getByPlaceholder("Search cities").fill("London");
    await page.getByRole("option", { name: /^London/ }).click();
    await expect
      .poll(() => convex.argsOf("notifications:updatePreferences").at(-1))
      .toEqual({ timeZoneMode: "manual", timeZone: "Europe/London" });
  });

  test("follows the device's time zone when it is automatic", async ({ page }) => {
    const preferences = { ...makePreferences(), timeZone: "America/New_York" };
    const convex = await installFakeConvex(page, {
      queries: { "notifications:getPreferences": () => preferences },
      writes: {
        "notifications:syncTimeZone": ({ timeZone }) => {
          preferences.timeZone = String(timeZone);
        },
      },
    });
    await signIn(page);
    await page.goto("/cube-lab/timer");
    await expect
      .poll(() => convex.argsOf("notifications:syncTimeZone").length, { timeout: 30_000 })
      .toBe(1);
    // Chromium may use either of the zone's two names.
    expect(String(convex.argsOf("notifications:syncTimeZone")[0].timeZone)).toMatch(
      /^Asia\/(Kolkata|Calcutta)$/,
    );
  });

  test("hands over settings an earlier version kept in the browser", async ({ page }) => {
    const preferences = { ...makePreferences(), saved: false, devices: 0 };
    const convex = await installFakeConvex(page, {
      queries: { "notifications:getPreferences": () => preferences },
    });
    await signIn(page);
    await page.addInitScript(() => {
      localStorage.setItem(
        "cubedev-notification-preferences",
        JSON.stringify({ algorithmReminders: false, coaching: { dailyPracticeTime: "08:00" } }),
      );
    });
    await page.goto("/cube-lab/timer");
    await expect
      .poll(() => convex.argsOf("notifications:importDevicePreferences"), { timeout: 30_000 })
      .toEqual([{ time: "08:00", categories: { algorithms: false } }]);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("cubedev-notification-preferences")))
      .toBeNull();
  });
});

test.describe("bell", () => {
  test("counts unread notifications, and opening it reads them", async ({ page }) => {
    const inbox = [
      {
        id: "n1",
        kind: "admin_broadcast",
        title: "New trainer",
        body: "Try the new trainer.",
        url: "/cube-lab/algorithm-trainer",
        createdAt: Date.now() - 60_000,
        read: false,
      },
      {
        id: "n2",
        kind: "daily_practice_reminder",
        title: "Yesterday's reminder",
        body: "Old news",
        url: "/cube-lab/timer",
        createdAt: Date.now() - 30 * 3_600_000,
        read: false,
      },
    ];
    const convex = await installFakeConvex(page, {
      queries: {
        "notifications:getPreferences": makePreferences,
        "notifications:list": () => inbox,
      },
      writes: {
        "notifications:markAllRead": () => {
          for (const item of inbox) item.read = true;
        },
      },
    });
    await signIn(page);
    await page.goto("/cube-lab/timer");

    await page.getByRole("button", { name: "Notifications: 1 unread" }).first().click({ timeout: 30_000 });
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "New trainer" })).toBeVisible();
    await expect(dialog.getByText("Yesterday's reminder")).toHaveCount(0);
    await expect.poll(() => convex.argsOf("notifications:markAllRead").length).toBe(1);

    await dialog.getByRole("button", { name: "Dismiss New trainer" }).click();
    await expect.poll(() => convex.argsOf("notifications:dismiss")).toEqual([{ id: "n1" }]);
  });

  test("records the click that opened a page and cleans its address", async ({ page }) => {
    const convex = await installFakeConvex(page, {
      queries: { "notifications:getPreferences": makePreferences },
    });
    await signIn(page);
    await page.goto("/cube-lab/timer?mode=x&nid=abc123");
    await expect
      .poll(() => convex.argsOf("notifications:recordClick"), { timeout: 30_000 })
      .toEqual([{ id: "abc123" }]);
    expect(new URL(page.url()).search).toBe("?mode=x");
  });
});

test.describe("broadcasts", () => {
  test("are written, checked and sent after a confirmation", async ({ page }) => {
    let broadcast: Record<string, unknown> | null = null;
    const convex = await installFakeConvex(page, {
      queries: {
        "notifications:getPreferences": makePreferences,
        "adminBroadcasts:list": () => (broadcast ? [broadcast] : []),
        "adminBroadcasts:get": () => broadcast,
        "admin:getAllUsersAdmin": ({ searchQuery }) =>
          PEOPLE.filter((p) => p.name.toLowerCase().includes(String(searchQuery).toLowerCase())),
      },
      writes: {
        "adminBroadcasts:estimateAudience": () => ({ recipients: 2, push: 1, complete: true }),
        "adminBroadcasts:create": ({ requestId: _, ...content }) => {
          broadcast = {
            ...content,
            _id: "b1",
            _creationTime: Date.now(),
            status: "draft",
            people: PEOPLE.slice(0, 2).map(({ _id, ...person }) => ({ id: _id, ...person })),
            updatedAt: Date.now(),
            counts: { recipients: 0, push: 0, delivered: 0, failed: 0, read: 0, clicked: 0 },
          };
          return "b1";
        },
        "adminBroadcasts:publish": () => {
          if (broadcast) {
            broadcast = {
              ...broadcast,
              status: "sent",
              completedAt: Date.now(),
              counts: { recipients: 2, push: 1, delivered: 1, failed: 0, read: 1, clicked: 1 },
            };
          }
        },
      },
    });
    await signIn(page, TEST_ADMIN_EMAIL);
    await page.goto("/admin/notifications");
    await expect(page.getByText("No broadcasts yet")).toBeVisible({ timeout: 30_000 });
    await page.getByRole("link", { name: "New broadcast" }).first().click();

    const send = page.getByRole("button", { name: "Send", exact: true }).filter({ visible: true });
    await send.click();
    await expect(page.getByText("Add a title")).toBeVisible();

    await page.getByLabel("Title").fill("New trainer");
    await page.getByLabel("Message", { exact: false }).first().fill("Try the new trainer.");
    await page.getByLabel("Link").fill("https://evil.example");
    await send.click();
    await expect(page.getByText(/Use a page on CubeDev/)).toBeVisible();
    await page.getByLabel("Link").fill("/cube-lab/algorithm-trainer");

    await page.getByRole("radio", { name: "People" }).click();
    await send.click();
    await expect(page.getByText("Choose at least one person")).toBeVisible();
    await page.getByPlaceholder("Search by name or WCA ID").fill("a");
    await page.getByRole("button", { name: /Alice Timer/ }).first().click();
    await page.getByRole("button", { name: /Bea Solver/ }).first().click();
    await page.getByRole("button", { name: /Cara Cube/ }).first().click();
    await page.getByRole("button", { name: "Remove Cara Cube" }).click();
    await expect(page.getByText("2 selected")).toBeVisible();
    await send.click();
    const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
    await expect(dialog.getByText(/2 people will receive this/)).toBeVisible();
    expect(convex.argsOf("adminBroadcasts:publish")).toHaveLength(0);
    await dialog.getByRole("button", { name: "Send now" }).click();

    await expect(page.getByText("Push delivered")).toBeVisible();
    expect(convex.argsOf("adminBroadcasts:create")[0]).toMatchObject({
      title: "New trainer",
      url: "/cube-lab/algorithm-trainer",
      audience: { kind: "people", userIds: ["u1", "u2"] },
    });
    expect(convex.argsOf("adminBroadcasts:publish")).toEqual([{ broadcastId: "b1" }]);
  });

  test("are closed to everyone else", async ({ page }) => {
    const convex = await installFakeConvex(page, {
      queries: { "notifications:getPreferences": makePreferences },
    });
    await signIn(page);
    await page.goto("/admin/notifications/broadcasts/new");
    await expect(page.getByText(/access denied|not authorized|permission/i).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByLabel("Title")).toHaveCount(0);
    expect(convex.calls.filter((c) => c.path.startsWith("adminBroadcasts"))).toEqual([]);
  });
});

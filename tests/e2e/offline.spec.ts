import { expect, test, type Page } from "@playwright/test";
import { createSessionToken, SESSION_COOKIE } from "../../lib/session";
import { applyTestEnv } from "../setup/env";

applyTestEnv();

/*
 * The e2e environment points Convex at a URL that never answers, so the
 * socket never connects: from the app's point of view it is offline. That
 * makes these the "practice with no connection" journeys. Uploading to the
 * server is covered by tests/convex/solve-sync.test.ts.
 */

const USER_ID = "e2e-offline-user";
const SESSION_ID = "k5700000000000000000000000000000";

async function signInWithCachedTimer(page: Page) {
  const token = await createSessionToken({
    userId: USER_ID,
    wcaId: "2018TEST01",
    email: "alice@example.com",
  });
  await page.context().addCookies([
    { name: SESSION_COOKIE, value: token, url: "http://127.0.0.1:3000" },
  ]);
  await page.addInitScript(
    ({ userId, sessionId }) => {
      // Only on the first load: later loads must see what the app stored.
      if (sessionStorage.getItem("e2e-seeded")) return;
      sessionStorage.setItem("e2e-seeded", "1");
      const session = {
        id: sessionId,
        name: "Main",
        event: "333",
        createdAt: new Date(0).toISOString(),
        solveCount: 0,
        convexId: sessionId,
      };
      localStorage.setItem(
        "wca_user",
        JSON.stringify({
          convexId: userId,
          name: "Alice",
          wcaId: "2018TEST01",
          email: "alice@example.com",
          loginTime: Date.now(),
        }),
      );
      // What an earlier online visit leaves behind.
      localStorage.setItem(`cubelab-timer-cache-${userId}-sessions`, JSON.stringify([session]));
      localStorage.setItem(`cubelab-timer-cache-${userId}-currentSession`, JSON.stringify(session));
      localStorage.setItem("cubelab-timer-mode", "manual");
      localStorage.setItem("cubelab-inspection-enabled", "false");
      localStorage.setItem("cubelab-selected-event", "333");
    },
    { userId: USER_ID, sessionId: SESSION_ID },
  );
}

/** Operations waiting in the user's offline outbox (IndexedDB). */
async function outbox(page: Page) {
  return await page.evaluate(async (userId) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(`cubedev-offline-${userId}`);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      if (!db.objectStoreNames.contains("ops")) return [];
      return await new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
        const request = db.transaction("ops").objectStore("ops").getAll();
        // Stored by random op id; upload order is `seq`.
        request.onsuccess = () =>
          resolve(
            (request.result as Array<{ seq: number }>).sort((a, b) => a.seq - b.seq) as never,
          );
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  }, USER_ID);
}

async function enterTime(page: Page, time: string) {
  const input = page.getByPlaceholder("e.g. 12.34 or 1:23.45 or DNF");
  await expect(input).toBeEnabled({ timeout: 30_000 });
  await input.fill(time);
  await input.press("Enter");
}

test.describe("practising offline", () => {
  test.skip(({ isMobile }) => isMobile, "one viewport is enough for the data path");

  test("records solves on the device and keeps them across a reload", async ({ page }) => {
    await signInWithCachedTimer(page);
    await page.goto("/cube-lab/timer");

    // The app says it's offline, in words, without blocking the timer.
    await expect(
      page.getByRole("button", { name: /Sync status: You're offline/ }).first(),
    ).toBeVisible({ timeout: 30_000 });

    await enterTime(page, "12.34");
    await enterTime(page, "9.87");

    const pendingSolves = page.getByRole("button", {
      name: /Saved on this device\. Syncs when you're back online/,
    });
    await expect(pendingSolves).toHaveCount(2);

    const ops = await outbox(page);
    expect(ops).toHaveLength(2);
    expect(ops.map((op) => op.kind)).toEqual(["create", "create"]);
    expect(ops.map((op) => op.time as number).sort((a, b) => a - b)).toEqual([9870, 12340]);
    expect(ops.every((op) => op.sessionId === SESSION_ID)).toBe(true);

    // Header count matches what is waiting.
    await expect(
      page.getByRole("button", { name: /Sync status: You're offline\. 2 changes are saved/ }).first(),
    ).toBeVisible();

    // Nothing is lost by closing or reloading the tab.
    await page.reload();
    await expect(pendingSolves).toHaveCount(2, { timeout: 30_000 });
    expect(await outbox(page)).toHaveLength(2);
  });

  test("folds penalties and deletes into solves that haven't synced", async ({ page }) => {
    await signInWithCachedTimer(page);
    await page.goto("/cube-lab/timer");
    await enterTime(page, "10.00");
    await expect.poll(async () => (await outbox(page)).length, { timeout: 15_000 }).toBe(1);

    // +2 on the last solve, by shortcut: it edits the pending solve rather
    // than queueing a second operation.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Alt+Shift+P");
    await expect
      .poll(async () => (await outbox(page))[0]?.penalty, { timeout: 15_000 })
      .toBe("+2");
    expect(await outbox(page)).toHaveLength(1);
    await expect(
      page.getByRole("button", { name: /Solve 1: 12\.00\+.*Saved on this device/ }),
    ).toBeVisible();

    // Undoing a solve the server never saw just forgets it.
    await page.keyboard.press("Alt+Z");
    await expect.poll(async () => (await outbox(page)).length, { timeout: 15_000 }).toBe(0);
  });

  test("explains the sync status and offers a backup", async ({ page }) => {
    await signInWithCachedTimer(page);
    await page.goto("/cube-lab/timer");
    await enterTime(page, "8.50");

    await page.getByRole("button", { name: /Sync status/ }).first().click();
    const sheet = page.getByRole("dialog", { name: "Sync status" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText("Waiting to sync")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Sync now" })).toBeDisabled();

    const download = page.waitForEvent("download");
    await sheet.getByRole("button", { name: "Download unsynced" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^cubedev-unsynced-solves-.*\.txt$/);
  });

  test("asks before signing out with unsynced solves", async ({ page }) => {
    // Several page loads and a menu; slow when other workers render 3D cubes.
    test.setTimeout(60_000);
    await signInWithCachedTimer(page);
    await page.goto("/cube-lab/timer");
    await enterTime(page, "7.77");
    await expect.poll(async () => (await outbox(page)).length, { timeout: 15_000 }).toBe(1);

    // The menu can miss a click made while the page is still settling.
    const signOutItem = page.getByRole("menuitem", { name: "Sign out" });
    await expect(async () => {
      if (!(await signOutItem.isVisible())) {
        await page.getByRole("button", { name: /Alice/ }).first().click();
      }
      await expect(signOutItem).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await signOutItem.click();

    const dialog = page.getByRole("alertdialog", { name: "Sign out before syncing?" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    expect(await outbox(page)).toHaveLength(1);
  });
});

/** Stores an offline practice pack, as an online visit to the trainer would. */
async function seedTrainerPack(page: Page) {
  await page.evaluate(async (userId) => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const d = now.getDate();
    const pad = (n: number) => String(n).padStart(2, "0");
    const day = {
      key: `${y}-${pad(m + 1)}-${pad(d)}`,
      start: new Date(y, m, d).getTime(),
      end: new Date(y, m, d + 1).getTime(),
    };
    const detail = (id: string, name: string) => ({
      key: `case:${id}`,
      ref: { kind: "case", caseId: id },
      name,
      setName: "PLL",
      setSlug: "pll",
      href: `/cube-lab/algorithm-trainer/cases/${id}`,
      puzzle: "3x3x3",
      notation: "R U R' U'",
      hints: ["headlights"],
      notes: null,
    });
    const pack = {
      builtFor: day,
      limits: { newPerDay: 3, reviewsPerDay: 30 },
      today: { limitedReviews: 0, newLearned: 0 },
      tracked: [],
      focus: {
        name: "PLL",
        remaining: 2,
        upcoming: [detail("k17aaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "T Perm"), detail("k17bbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "Y Perm")],
      },
      customSets: [],
    };
    // Wait for the app to create its database; opening it first would
    // create an empty one.
    const name = `cubedev-offline-${userId}`;
    for (let i = 0; i < 100; i++) {
      if ((await indexedDB.databases()).some((info) => info.name === name)) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("meta", "readwrite");
      tx.objectStore("meta").put(pack, "trainer-pack");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, USER_ID);
}

test.describe("algorithm practice offline", () => {
  test.skip(({ isMobile }) => isMobile, "one viewport is enough for the data path");

  test("learns from the stored pack and keeps the answers on the device", async ({ page }) => {
    await signInWithCachedTimer(page);
    await page.goto("/cube-lab/timer");
    await expect(page.getByPlaceholder("e.g. 12.34 or 1:23.45 or DNF")).toBeVisible({
      timeout: 30_000,
    });
    await seedTrainerPack(page);

    await page.goto("/cube-lab/algorithm-trainer/practice?mode=learn");
    await expect(page.getByText(/practising with the algorithms saved on this device/)).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText("T Perm").first()).toBeVisible();
    // Needs the server, so it's disabled with the reason instead of failing.
    await expect(page.getByRole("button", { name: "I already know this" })).toBeDisabled();
    await expect(page.getByText("Marking it as known will be available when you're back online.")).toBeVisible();

    // Both introductions come first, then the first test (see advanceSession).
    await page.getByRole("button", { name: "Ready to try it" }).click();
    await expect(page.getByText("Y Perm").first()).toBeVisible();
    await page.getByRole("button", { name: "Ready to try it" }).click();
    await page.getByRole("button", { name: "Show answer" }).click();
    await page.getByRole("button", { name: /^Good/ }).click();

    await expect
      .poll(async () => (await outbox(page)).map((op) => op.kind), { timeout: 15_000 })
      .toEqual(["trainer.start", "trainer.start", "trainer.review"]);
    const review = (await outbox(page)).find((op) => op.kind === "trainer.review")!;
    expect(review).toMatchObject({ rating: "good", mode: "learn", expectedReviewCount: 0 });

    // Undoing an answer that never left the device just forgets it.
    await page.getByRole("button", { name: "Undo last answer" }).click();
    await expect
      .poll(async () => (await outbox(page)).map((op) => op.kind), { timeout: 15_000 })
      .toEqual(["trainer.start", "trainer.start"]);
  });
});

test.describe("online-only features while offline", () => {
  test.skip(({ isMobile }) => isMobile, "one viewport is enough");

  test("say they need a connection instead of loading forever", async ({ page }) => {
    await signInWithCachedTimer(page);
    await page.goto("/cube-lab/coach");
    await expect(page.getByText(/Coach needs the internet/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("link", { name: /^Timer/ }).last()).toBeVisible();

    // The sidebar shows it as unavailable rather than a dead link.
    const challenges = page.getByRole("link", { name: /Challenge Rooms/ });
    await expect(challenges).toHaveAttribute("aria-disabled", "true");
    await expect(challenges).toContainText("Unavailable offline");

    await page.goto("/cube-lab/algorithm-trainer");
    await expect(page.getByText(/Your Today plan needs the internet/)).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("link", { name: /^Review due/ })).toHaveAttribute(
      "href",
      /practice\?mode=due/,
    );
  });

  test("disable settings that save to the account, and keep local ones", async ({ page }) => {
    await signInWithCachedTimer(page);
    await page.goto("/me");
    await expect(
      page.getByText(/Account settings are unavailable until your connection is restored/),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("switch", { name: "Push Notifications" })).toBeDisabled();
    // App & offline is local and stays usable.
    await expect(page.getByRole("heading", { name: "App & offline" })).toBeVisible();
  });

  test("disable session changes on the timer, but not switching", async ({ page }) => {
    await signInWithCachedTimer(page);
    await page.goto("/cube-lab/timer");
    await page.getByRole("button", { name: /Main/ }).first().click({ timeout: 30_000 });
    await expect(page.getByText(/You can still switch sessions/)).toBeVisible();
    await expect(page.getByRole("button", { name: "New session" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Rename Main/ })).toHaveCount(0);
  });
});

test.describe("public pages while offline", () => {
  test.skip(({ isMobile }) => isMobile, "one viewport is enough");

  test("stay readable when only the live connection is down", async ({ page }) => {
    // No Convex here, but the site itself is reachable: About must not say offline.
    await page.goto("/about");
    await page.waitForTimeout(9_000);
    await expect(page.getByText("You're offline")).toHaveCount(0);
  });

  test("say the site is unreachable when the network is gone", async ({ page, context }) => {
    await page.goto("/about");
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(page.getByText("You're offline")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/This page needs the internet/)).toBeVisible();
    // The page itself is covered, and menus only offer what works offline.
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
    for (const name of ["Cubers", "WCA Tools", "Contact", "Help", "Privacy"]) {
      await expect(page.getByRole("link", { name, exact: true })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
    }
    // The site header stays, so it still feels like CubeDev.
    await expect(page.getByRole("banner").first()).toBeVisible();
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByText("You're offline")).toHaveCount(0, { timeout: 15_000 });
  });
});

test.describe("sessions and unsynced work", () => {
  test.skip(({ isMobile }) => isMobile, "one viewport is enough");

  test("signing out offline stays signed out", async ({ page, context }) => {
    test.setTimeout(60_000);
    await signInWithCachedTimer(page);
    await page.goto("/cube-lab/timer");
    await expect(page.getByPlaceholder("e.g. 12.34 or 1:23.45 or DNF")).toBeVisible({
      timeout: 30_000,
    });
    const signOutItem = page.getByRole("menuitem", { name: "Sign out" });
    await expect(async () => {
      if (!(await signOutItem.isVisible())) {
        await page.getByRole("button", { name: /Alice/ }).first().click();
      }
      await expect(signOutItem).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });

    await context.setOffline(true);
    await signOutItem.click();
    await expect(page.getByText("Authentication Required")).toBeVisible();
    expect((await context.cookies()).some((c) => c.name === SESSION_COOKIE)).toBe(true);

    // Back online, the cookie is still there but must not sign Alice in again.
    await context.setOffline(false);
    await page.goto("/cube-lab/timer");
    await expect(page.getByText("Authentication Required")).toBeVisible();
    await expect
      .poll(async () => (await context.cookies()).some((c) => c.name === SESSION_COOKIE))
      .toBe(false);
  });

  test("an ended session mentions the work waiting on this device", async ({ page, context }) => {
    test.setTimeout(60_000);
    await signInWithCachedTimer(page);
    await page.goto("/cube-lab/timer");
    await enterTime(page, "11.11");
    await expect.poll(async () => (await outbox(page)).length, { timeout: 15_000 }).toBe(1);
    await context.clearCookies();
    await page.reload();
    await expect(page.getByText("Authentication Required")).toBeVisible();
    await expect(page.getByText(/1 change saved on this device hasn't synced yet/)).toBeVisible();
    expect(await outbox(page)).toHaveLength(1);
  });

  test("losing the connection keeps what was being typed", async ({ page, context }) => {
    // The page's own reachability check: from here on React runs the form, so
    // typing isn't undone by hydration.
    const reached = page.waitForResponse("**/api/health");
    await page.goto("/contact");
    await (await reached).finished();
    const field = page.getByRole("textbox").first();
    await field.fill("Half a message");
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(page.getByText("You're offline")).toBeVisible({ timeout: 15_000 });
    // The form can't be used offline, but what was typed is there on return.
    await expect(field).toHaveCount(0);
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(field).toBeVisible({ timeout: 15_000 });
    await expect(field).toHaveValue("Half a message");
  });
});

test.describe("service worker offline", () => {
  test.skip(({ isMobile }) => isMobile, "one viewport is enough");

  test("opens the timer with no network after one online visit", async ({
    page,
    context,
    request,
  }) => {
    // Installs a worker, precaches pages, reloads offline and navigates.
    test.setTimeout(120_000);
    const sw = await (await request.get("/sw.js")).text();
    const caching = sw.includes('"true" === "true"');
    // In CI this must run: skipping it would leave offline launch unproven.
    if (process.env.PLAYWRIGHT_SERVER === "production") expect(caching).toBe(true);
    test.skip(!caching, "caching is off in development; run against a production build");
    expect(sw, "the worker knows this build's files").toMatch(/_next\/static\/chunks\/[^"]+\.js/);

    await signInWithCachedTimer(page);
    await page.goto("/cube-lab/timer");
    // Wait until the worker controls the page and has stored the shell.
    await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, null, {
      timeout: 60_000,
    });
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const cache = await caches.open("cubedev-pages");
            return (await cache.keys()).map((r) => new URL(r.url).pathname);
          }),
        { timeout: 60_000 },
      )
      .toEqual(expect.arrayContaining(["/offline", "/cube-lab/timer"]));
    // The worker stores the whole build once the page has settled.
    const buildFiles = new Set(sw.match(/\/_next\/static\/[^"]+/g));
    await expect
      .poll(
        () =>
          page.evaluate(async () => (await (await caches.open("cubedev-static")).keys()).length),
        { timeout: 60_000 },
      )
      .toBeGreaterThanOrEqual(buildFiles.size);

    await context.setOffline(true);
    await page.reload();
    // Scrambles come from cubing.js workers, which must be in the cache too.
    await expect(page.locator('[aria-label^="Scramble: "]').first()).toHaveAttribute(
      "aria-label",
      /Scramble: [RUFLDB]/,
      { timeout: 45_000 },
    );
    await enterTime(page, "15.15");
    await expect(
      page.getByRole("button", { name: /Saved on this device\. Syncs when you're back online/ }),
    ).toHaveCount(1);

    // Parts never opened online work too: the edit dialog, another event's
    // scrambler, and the logo in the sidebar.
    await page.getByRole("button", { name: /Solve 1: 15\.15/ }).click();
    await page.getByRole("button", { name: "Edit solve time" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(2);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
    const logo = page.getByRole("img", { name: "CubeDev" }).first();
    expect(await logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

    await page.evaluate(() => localStorage.setItem("cubelab-selected-event", "pyram"));
    await page.goto("/cube-lab/timer");
    await expect(page.locator('[aria-label^="Scramble: "]').first()).toHaveAttribute(
      "aria-label",
      /Scramble: [RULB]/,
      { timeout: 45_000 },
    );

    // Typed into the address bar: the notice comes first, with no skeleton.
    for (const url of ["/cuber", "/cube-lab/coach", "/help"]) {
      await page.goto(url, { waitUntil: "commit" });
      await expect(page.getByText("You're offline").first()).toBeVisible({ timeout: 3_000 });
      await expect(page.locator(".skeleton")).toHaveCount(0);
    }
    await expect(page.getByRole("link", { name: /^Timer/ })).toHaveAttribute("href", "/cube-lab/timer");

    // The page that was asked for loads by itself once the network is back.
    await context.setOffline(false);
    await expect(page.getByText("You're offline")).toHaveCount(0, { timeout: 20_000 });
    await expect(page).toHaveURL(/\/help$/);
  });
});

test.describe("installable app", () => {
  test("serves a valid manifest", async ({ request }) => {
    const response = await request.get("/manifest.webmanifest");
    expect(response.ok()).toBe(true);
    const manifest = await response.json();
    expect(manifest).toMatchObject({
      name: "CubeDev",
      display: "standalone",
      start_url: "/cube-lab/timer?source=pwa",
      scope: "/",
    });
    const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === "maskable")).toBe(true);
    for (const icon of manifest.icons) {
      expect((await request.get(icon.src)).ok()).toBe(true);
    }
  });

  test("serves the service worker with push intact", async ({ request }) => {
    const response = await request.get("/sw.js");
    expect(response.ok()).toBe(true);
    expect(response.headers()["content-type"]).toContain("javascript");
    expect(response.headers()["service-worker-allowed"]).toBe("/");
    expect(await response.text()).toContain('addEventListener("push"');
  });

  test("has an offline page that needs no data", async ({ page }) => {
    await page.goto("/offline");
    await expect(page.getByText("You're offline")).toBeVisible();
    await expect(page.getByRole("link", { name: /^Timer/ })).toHaveAttribute(
      "href",
      "/cube-lab/timer",
    );
  });
});

import { expect, test } from "@playwright/test";
import { createSessionToken, SESSION_COOKIE } from "../../lib/session";
import { applyTestEnv } from "../setup/env";

applyTestEnv();

async function signIn(page: import("@playwright/test").Page) {
  const token = await createSessionToken({
    userId: "e2e-user",
    wcaId: "2018TEST01",
    email: "alice@example.com",
  });
  await page.context().addCookies([
    { name: SESSION_COOKIE, value: token, url: "http://127.0.0.1:3000" },
  ]);
  await page.addInitScript(() => {
    localStorage.setItem(
      "wca_user",
      JSON.stringify({
        convexId: "e2e-user",
        name: "Alice",
        wcaId: "2018TEST01",
        email: "alice@example.com",
        loginTime: Date.now(),
      }),
    );
    // There is no backend in e2e, so the timer runs offline from the
    // session an earlier visit would have cached; without it, it says the
    // timer isn't on this device yet instead of showing the timer.
    const session = {
      id: "k5700000000000000000000000000001",
      name: "Main",
      event: "333",
      createdAt: new Date(0).toISOString(),
      solveCount: 0,
      convexId: "k5700000000000000000000000000001",
    };
    localStorage.setItem("cubelab-timer-cache-e2e-user-sessions", JSON.stringify([session]));
    localStorage.setItem("cubelab-timer-cache-e2e-user-currentSession", JSON.stringify(session));
  });
}

test.describe("compact timer layout", () => {
  test("is the default and never scrolls the page", async ({ page }) => {
    await signIn(page);
    await page.goto("/cube-lab/timer");

    // Set pre-hydration by the blocking script, so the first paint is correct.
    await expect(page.locator("html")).toHaveAttribute(
      "data-timer-layout",
      "compact",
    );

    // The whole point of the layout: it fits, whether it is showing the
    // loading shell or the timer itself.
    const overflows = await page.evaluate(() => {
      const el = document.scrollingElement!;
      return el.scrollHeight - el.clientHeight;
    });
    expect(overflows).toBeLessThanOrEqual(1);
  });

  test("keeps the whole timer card on screen on a small phone", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await signIn(page);
    await page.goto("/cube-lab/timer");

    const digits = page.locator(".timer-text").first();
    await expect(digits).toBeVisible();

    // The timer row is the last thing to give up height: its digits must be
    // fully inside the viewport, not clipped by the scramble or the dock.
    const box = await digits.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(667);

    const overflows = await page.evaluate(() => {
      const el = document.scrollingElement!;
      return el.scrollHeight - el.clientHeight;
    });
    expect(overflows).toBeLessThanOrEqual(1);
  });

  test("honours the cards layout preference", async ({ page }) => {
    await signIn(page);
    await page.addInitScript(() => {
      localStorage.setItem(
        "cubedev-theme-preferences",
        JSON.stringify({ timerLayout: "cards" }),
      );
    });
    await page.goto("/cube-lab/timer");

    await expect(page.locator("html")).toHaveAttribute(
      "data-timer-layout",
      "cards",
    );
  });
});

import { expect, test } from "@playwright/test";

/*
 * Regression: the mobile menu used to render inside the sticky header, so
 * opening it grew the header and pushed the page down. It must overlay the
 * page instead, lock background scroll, and close on Escape, scrim tap and
 * navigation. Desktop navigation must be unaffected.
 */

test.describe("mobile navigation", () => {
  test.skip(({ isMobile }) => !isMobile, "mobile-only behaviour");

  test("overlays the page without moving it", async ({ page }) => {
    await page.goto("/about");
    // Scroll down, then up a little so the auto-hiding header is visible.
    await page.evaluate(() => window.scrollTo(0, 400));
    await page.waitForTimeout(300);
    await page.evaluate(() => window.scrollTo(0, 300));
    await page.waitForTimeout(600);

    const content = page.locator("h1").first();
    const before = await content.boundingBox();
    const scrollBefore = await page.evaluate(() => window.scrollY);

    await page.getByRole("button", { name: "Open menu" }).click();
    const panel = page.getByRole("dialog", { name: "Site navigation" });
    await expect(panel).toBeVisible();

    const after = await content.boundingBox();
    expect(after?.y).toBeCloseTo(before!.y, 0);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");

    // The header bar (with its close button) stays above the panel.
    await expect(page.getByRole("button", { name: "Close menu" }).first()).toBeVisible();
  });

  test("closes on Escape, scrim tap and navigation", async ({ page }) => {
    await page.goto("/about");
    const open = page.getByRole("button", { name: "Open menu" });
    const panel = page.getByRole("dialog", { name: "Site navigation" });

    await open.click();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    expect(await page.evaluate(() => document.body.style.overflow)).not.toBe("hidden");

    await open.click();
    await page.mouse.click(10, page.viewportSize()!.height - 10);
    await expect(panel).toBeHidden();

    await open.click();
    await panel.getByRole("link", { name: "Contact" }).click();
    await expect(page).toHaveURL(/\/contact$/);
    await expect(panel).toBeHidden();
  });
});

test.describe("desktop navigation", () => {
  test.skip(({ isMobile }) => isMobile, "desktop-only behaviour");

  test("shows inline links and no menu button", async ({ page }) => {
    await page.goto("/about");
    await expect(page.getByRole("button", { name: "Open menu" })).toBeHidden();
    await expect(page.getByRole("banner").getByRole("link", { name: "Contact" })).toBeVisible();
  });
});

test.describe("feedback prompt", () => {
  test("never appears on admin pages", async ({ page }) => {
    await page.goto("/admin");
    await page.waitForTimeout(4000);
    await expect(page.getByTestId("feedback-prompt")).toHaveCount(0);
  });
});

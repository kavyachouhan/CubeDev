import { expect, test } from "@playwright/test";

// Network-free checks only: lookups that need the WCA API are covered by the
// API route tests with a mocked upstream.

test("old /wca-stats tabs redirect to their WCA Tools pages", async ({ page }) => {
  await page.goto("/wca-stats?tab=kinch");
  await expect(page).toHaveURL(/\/wca-tools\/kinch/);
  await page.goto("/wca-stats");
  await expect(page).toHaveURL(/\/wca-tools$/);
});

test("landing page links to every tool", async ({ page }) => {
  await page.goto("/wca-tools");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("WCA");
  for (const name of [
    "Average & Target Calculator",
    "Kinch Rank",
    "Sum of Ranks",
    "Competitor Comparison",
    "WCA Birthday",
    "Record Streak",
  ]) {
    await expect(page.getByRole("link", { name: new RegExp(name) })).toBeVisible();
  }
});

test("average calculator works offline", async ({ page, context }) => {
  await page.goto("/wca-tools/average-calculator");
  await expect(page.getByLabel("Attempt 1")).toBeVisible();
  await context.setOffline(true);

  // Values typed before the page finishes hydrating can be reset: re-enter
  // them until the calculator has taken them.
  await expect(async () => {
    for (const [i, time] of ["10.00", "11.00", "12.00", "13.00"].entries()) {
      await page.getByLabel(`Attempt ${i + 1}`).fill(time);
    }
    await expect(page.getByText("Best possible")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await expect(page.getByText("11.00", { exact: true })).toBeVisible();

  await page.getByLabel("Target average").fill("11.50");
  await expect(page.getByText(/You need 11\.48 or faster on attempt 5/)).toBeVisible();

  await page.getByLabel("Attempt 5").fill("DNF");
  await expect(page.getByText("12.00", { exact: true }).first()).toBeVisible();
  await context.setOffline(false);
});

test("lookup tools validate WCA IDs before any request", async ({ page }) => {
  await page.goto("/wca-tools/kinch");
  await page.getByLabel("WCA ID").fill("NOTANID");
  await page.getByRole("button", { name: "Calculate", exact: true }).click();
  await expect(page.getByText(/A WCA ID is 4 digits, 4 letters and 2 digits/)).toBeVisible();
});

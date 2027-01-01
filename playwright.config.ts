import { defineConfig, devices } from "@playwright/test";
import { applyTestEnv } from "./tests/setup/env";

applyTestEnv();

// CI uses installed Chrome. Locally, PLAYWRIGHT_CHANNEL=chromium runs the
// browser from `npx playwright install chromium` instead.
const channel = process.env.PLAYWRIGHT_CHANNEL ?? "chrome";
// PLAYWRIGHT_PORT runs the tests on their own server (with the test env)
// when a dev server is already using 3000.
const port = Number(process.env.PLAYWRIGHT_PORT ?? 3000);
// PLAYWRIGHT_SERVER=production builds and serves the real app. The service
// worker only caches in production, so its tests need this (CI sets it).
const production = process.env.PLAYWRIGHT_SERVER === "production";
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  // Offline states take seconds to settle, and single steps may wait 30 s.
  timeout: 60_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], channel },
    },
    {
      name: "mobile-chrome",
      use: { ...devices["Pixel 5"], channel },
    },
  ],
  webServer: {
    command: production
      ? `npx next build --turbopack && npx next start -p ${port}`
      : `npx next dev --turbopack -p ${port}`,
    url: baseURL,
    reuseExistingServer: true,
    timeout: production ? 600_000 : 180_000,
    // Playwright's env only accepts defined values, so drop unset vars.
    env: Object.fromEntries(
      Object.entries({
        ...process.env,
        ...(production && { NODE_ENV: "production" }),
      }).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
  },
});
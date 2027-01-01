/**
 * The pages that work without a connection. Everything else is unavailable
 * offline: its links are disabled and opening it shows the offline notice.
 * lib/pwa/service-worker.js stores these same pages (a test keeps them in step).
 */
export const OFFLINE_PAGES = [
  "/cube-lab/timer",
  "/cube-lab/statistics",
  "/cube-lab/algorithm-trainer/practice",
  "/me",
  "/wca-tools/average-calculator",
] as const;

/** Whether a link works offline. Query and hash don't matter. */
export function worksOffline(href: string): boolean {
  const path = href.split(/[?#]/)[0].replace(/(.)\/$/, "$1");
  return (OFFLINE_PAGES as readonly string[]).includes(path);
}

/** Said wherever a link or control is disabled for this reason. */
export const UNAVAILABLE_OFFLINE = "Unavailable offline";

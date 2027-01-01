"use client";

/**
 * Asks the service worker to store every build file while online, so parts of
 * Cube Lab that load on demand (a scrambler for another event, the 3D cube,
 * dialogs) also work the first time they're opened offline. Files already
 * stored are skipped, so after the first time only what a deploy changed is
 * downloaded.
 *
 * Rendered for signed-in Cube Lab pages only: visitors reading a public page
 * don't pay for it, and neither do people saving data.
 */
import { useEffect } from "react";

/** After the page has settled, so it never competes with what's on screen. */
const DELAY_MS = 8_000;

export function OfflineFiles() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } })
      .connection;
    if (connection?.saveData) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      // On a first visit over a slow connection the worker may still be
      // installing: wait for it rather than miss the chance.
      void navigator.serviceWorker.ready.then((registration) => {
        if (cancelled || !navigator.onLine) return;
        registration.active?.postMessage({ type: "CACHE_BUILD" });
      });
    }, DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);
  return null;
}

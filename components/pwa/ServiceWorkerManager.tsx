"use client";

/**
 * Registers the service worker (app/sw.js/route.ts) and looks after it:
 * - offers a reload when a new version is ready, but never while the user is
 *   mid-solve (lib/activity), and only reloads once they agree;
 * - tells the worker which build files this page loaded, so lazily loaded
 *   screens (scrambles, charts) work offline next time;
 * - checks for a new version when the tab comes back into view.
 */
import { useEffect, useRef } from "react";
import { useToast } from "@/components/ui/Toast";
import { hasActiveActivity, subscribeActivity } from "@/lib/activity";
import { listenForInstallPrompt } from "@/lib/pwa/install";

const SW_URL = "/sw.js";
const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;

function swEnabled() {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.NEXT_PUBLIC_ENABLE_SW_CACHING === "true"
  );
}

/** Same-origin build files this page has loaded so far. */
function loadedStaticUrls(): string[] {
  return performance
    .getEntriesByType("resource")
    .map((entry) => entry.name)
    .filter((url) => {
      try {
        const parsed = new URL(url);
        return (
          parsed.origin === location.origin &&
          parsed.pathname.startsWith("/_next/static/")
        );
      } catch {
        return false;
      }
    });
}

export function ServiceWorkerManager() {
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;

  useEffect(() => {
    listenForInstallPrompt();
    if (!("serviceWorker" in navigator) || !swEnabled()) return;

    let disposed = false;
    let acceptedUpdate = false;
    let lastUpdateCheck = Date.now();
    let promptedFor: ServiceWorker | null = null;
    let stopWaitingForIdle: (() => void) | null = null;

    const onControllerChange = () => {
      // The first install also takes control (clients.claim); only reload
      // when the user asked for the new version.
      if (acceptedUpdate) window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    const offerUpdate = (worker: ServiceWorker) => {
      if (disposed || promptedFor === worker) return;
      const show = () => {
        promptedFor = worker;
        toastRef.current.info("A new version of CubeDev is ready", {
          description: "Reload to update. Your solves are safe.",
          duration: Infinity,
          action: {
            label: "Reload",
            onClick: () => {
              acceptedUpdate = true;
              worker.postMessage({ type: "SKIP_WAITING" });
            },
          },
        });
      };
      if (!hasActiveActivity()) return show();
      // Mid-solve: wait for the timer to stop before asking.
      stopWaitingForIdle?.();
      stopWaitingForIdle = subscribeActivity(() => {
        if (hasActiveActivity()) return;
        stopWaitingForIdle?.();
        stopWaitingForIdle = null;
        show();
      });
    };

    const sendLoadedUrls = (registration: ServiceWorkerRegistration) => {
      registration.active?.postMessage({ type: "CACHE_URLS", urls: loadedStaticUrls() });
    };

    let observer: PerformanceObserver | null = null;
    let flushTimer: number | null = null;
    let onVisible: (() => void) | null = null;

    void (async () => {
      let registration: ServiceWorkerRegistration;
      try {
        registration = await navigator.serviceWorker.register(SW_URL, {
          scope: "/",
          updateViaCache: "none",
        });
      } catch (error) {
        console.error("Service worker registration failed", error);
        return;
      }
      if (disposed) return;

      if (registration.waiting && navigator.serviceWorker.controller) {
        offerUpdate(registration.waiting);
      }
      registration.addEventListener("updatefound", () => {
        const installing = registration.installing;
        installing?.addEventListener("statechange", () => {
          if (installing.state === "installed" && navigator.serviceWorker.controller) {
            offerUpdate(installing);
          }
        });
      });

      const ready = await navigator.serviceWorker.ready;
      if (disposed) return;
      sendLoadedUrls(ready);

      // Files loaded later (lazy screens, the scramble worker) in batches.
      if (typeof PerformanceObserver !== "undefined") {
        observer = new PerformanceObserver(() => {
          if (flushTimer !== null) return;
          flushTimer = window.setTimeout(() => {
            flushTimer = null;
            sendLoadedUrls(ready);
          }, 3000);
        });
        observer.observe({ type: "resource", buffered: false });
      }

      onVisible = () => {
        if (document.visibilityState !== "visible") return;
        if (Date.now() - lastUpdateCheck < UPDATE_CHECK_INTERVAL_MS) return;
        lastUpdateCheck = Date.now();
        void registration.update().catch(() => undefined);
      };
      document.addEventListener("visibilitychange", onVisible);
    })();

    return () => {
      disposed = true;
      stopWaitingForIdle?.();
      observer?.disconnect();
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      if (onVisible) document.removeEventListener("visibilitychange", onVisible);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  return null;
}

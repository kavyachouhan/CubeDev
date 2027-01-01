/* eslint-disable */
/**
 * CubeDev service worker: offline app shell + push notifications.
 *
 * Served by app/sw.js/route.ts, which replaces the two placeholders below
 * with the build's version and whether caching is on (off in development so
 * hot reload is never served stale files). Keep this file plain JavaScript:
 * it runs in the browser as is.
 *
 * Caching, by request:
 * - /_next/static/**  hashed, immutable build files: cache first, kept across
 *   versions (an open tab from the previous build can still load its chunks).
 *   Trimming removes other builds' files first, never this build's.
 * - page navigations  the network. Pages that work offline (PRECACHE_PAGES)
 *   fall back to their stored copy, also when the network is too slow. Any
 *   other page shows /offline at once, not a shell that can't load.
 *   Pages render on the client, so their HTML holds no user data.
 * - icons, logos, sounds  the cached copy, refreshed in the background.
 * - everything else (API routes, Convex, WCA, RSC payloads)  the network,
 *   untouched. User data never enters these caches.
 *
 * Saving a copy is never allowed to break the page: if it fails (storage full),
 * the response is still returned.
 *
 * Updates: a new version installs and waits; the page asks the user to
 * reload (never mid-solve) and then sends SKIP_WAITING.
 */

const VERSION = "__CUBEDEV_SW_VERSION__";
const CACHING_ENABLED = "__CUBEDEV_SW_CACHING__" === "true";

/** Every file of this build; app/sw.js/route.ts fills it in. */
const BUILD_FILES = /*__CUBEDEV_SW_FILES__*/ [];

/** Hashed names identify a file; hosts may add a deployment id as a query. */
const ANY_SEARCH = { ignoreSearch: true };

const STATIC_CACHE = "cubedev-static";
const PAGES_CACHE = "cubedev-pages";
const ASSETS_CACHE = "cubedev-assets";
const KNOWN_CACHES = [STATIC_CACHE, PAGES_CACHE, ASSETS_CACHE];

const MAX_STATIC_ENTRIES = 600;
const MAX_ASSET_ENTRIES = 80;
const NETWORK_TIMEOUT_MS = 4000;
/** Downloads at a time when storing the whole build. */
const FETCH_CONCURRENCY = 6;

const OFFLINE_URL = "/offline";
/**
 * Pages that work offline, stored at install: OFFLINE_PAGES in
 * lib/offline/offline-pages.ts, and the offline page itself.
 */
const PRECACHE_PAGES = [
  OFFLINE_URL,
  "/cube-lab/timer",
  "/cube-lab/statistics",
  "/cube-lab/algorithm-trainer/practice",
  "/me",
  "/wca-tools/average-calculator",
];
const PRECACHE_ASSETS = [
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/cubedev_logo.png",
];

/**
 * How to handle a request. Pure (no globals), so it is unit tested from
 * tests/unit/pwa/service-worker.test.ts.
 *
 * @param {{ url: string, method: string, mode: string, isRsc: boolean, origin: string, hasRange?: boolean }} req
 * @returns {"static" | "asset" | "page" | "page-no-store" | "network"}
 */
function classifyRequest(req) {
  if (req.method !== "GET") return "network";
  const url = new URL(req.url);
  if (url.origin !== req.origin) return "network";
  const path = url.pathname;

  if (path === "/sw.js") return "network";
  if (path.startsWith("/_next/static/")) return "static";
  // React Server Component payloads are tied to one build and one router
  // state; let them fail offline so Next falls back to a full page load.
  if (req.isRsc || url.searchParams.has("_rsc")) return "network";
  // Audio and video ask for byte ranges. Partial answers can't be stored, and
  // some browsers reject a full one, so the browser handles these itself.
  if (req.hasRange) return "network";
  // The site's own images, resized. Not avatars and other remote pictures.
  if (path === "/_next/image") {
    return (url.searchParams.get("url") || "").startsWith("/cubedev_logo") ? "asset" : "network";
  }
  if (path.startsWith("/api/") || path.startsWith("/_next/")) return "network";

  if (req.mode === "navigate") {
    return PRECACHE_PAGES.includes(path) ? "page" : "page-no-store";
  }

  if (
    path.startsWith("/icons/") ||
    path.startsWith("/cube-icons/") ||
    path.startsWith("/sounds/") ||
    path.startsWith("/cubedev_logo") ||
    path === "/favicon.ico" ||
    path === "/manifest.webmanifest" ||
    path === "/wca_logo.png"
  ) {
    return "asset";
  }
  return "network";
}

/** /_next/static URLs found in a page's HTML: what it needs to boot. */
function staticUrlsInHtml(html) {
  const urls = new Set();
  const pattern = /["'(](\/_next\/static\/[^"'()\s]+)["')]/g;
  let match;
  while ((match = pattern.exec(html)) !== null) urls.add(match[1]);
  return Array.from(urls);
}

/* ------------------------------------------------------------- caches */

/** Stores a copy if it can. Never throws: the page matters more than the copy. */
async function save(cache, key, response) {
  // Only complete, same-origin answers. (A 206 is part of a file.)
  if (response.status !== 200 || response.type !== "basic") return false;
  try {
    await cache.put(key, response);
    return true;
  } catch {
    return false;
  }
}

/** Removes the oldest entries over the limit, `keep` (paths) excepted. */
async function trimCache(name, maxEntries, keep = []) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  const kept = new Set(keep);
  let over = keys.length - maxEntries;
  // Cache keys come back oldest first.
  for (const key of keys) {
    if (over <= 0) return;
    if (kept.has(new URL(key.url).pathname)) continue;
    await cache.delete(key);
    over--;
  }
}

function trimStatic() {
  return trimCache(STATIC_CACHE, MAX_STATIC_ENTRIES, BUILD_FILES);
}

/** Stores build files that aren't stored yet. Resolves true if all are now. */
async function cacheStaticUrls(urls) {
  const cache = await caches.open(STATIC_CACHE);
  const queue = Array.from(new Set(urls));
  let complete = true;
  const next = async () => {
    for (let url = queue.shift(); url !== undefined; url = queue.shift()) {
      try {
        if (await cache.match(url, ANY_SEARCH)) continue;
        const response = await fetch(url, { credentials: "same-origin" });
        if (!(await save(cache, url, response))) complete = false;
      } catch {
        complete = false;
      }
    }
  };
  await Promise.all(Array.from({ length: FETCH_CONCURRENCY }, next));
  await trimStatic();
  return complete;
}

/** Stores a page and the build files it boots with. */
async function precachePage(path) {
  const response = await fetch(path, { credentials: "same-origin", cache: "no-store" });
  if (!response.ok) throw new Error(`Precache failed for ${path}: ${response.status}`);
  const html = await response.clone().text();
  const pages = await caches.open(PAGES_CACHE);
  await pages.put(path, response);
  await cacheStaticUrls(staticUrlsInHtml(html));
}

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms));
}

async function staticFile(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request, ANY_SEARCH);
  if (cached) return cached;
  const response = await fetch(request);
  void save(cache, request, response.clone()).then((saved) => saved && trimStatic());
  return response;
}

/** Icons and logos keep their names when they change, so refresh the copy. */
async function assetFile(event) {
  const { request } = event;
  const cache = await caches.open(ASSETS_CACHE);
  const cached = await cache.match(request);
  const refresh = fetch(request).then((response) => {
    void save(cache, request, response.clone()).then(
      (saved) => saved && trimCache(ASSETS_CACHE, MAX_ASSET_ENTRIES, PRECACHE_ASSETS),
    );
    return response;
  });
  if (cached) {
    event.waitUntil(refresh.catch(() => undefined));
    return cached;
  }
  try {
    return await refresh;
  } catch (error) {
    // A size of the logo this device never loaded: the original will do.
    const original = new URL(request.url).searchParams.get("url");
    const fallback =
      original && ((await cache.match(original)) || (await cache.match("/cubedev_logo.png")));
    if (fallback) return fallback;
    throw error;
  }
}

/** The page's key in the cache: its path, so ?source=pwa etc. share it. */
function pageKey(request) {
  const url = new URL(request.url);
  return url.origin + url.pathname;
}

async function offlineFallback() {
  const cached = await caches.match(OFFLINE_URL, { cacheName: PAGES_CACHE });
  return (
    cached ||
    new Response("You're offline.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    })
  );
}

async function networkFirstPage(request, store) {
  const cache = await caches.open(PAGES_CACHE);
  const network = fetch(request).then(async (response) => {
    // Never a redirect or an error page.
    if (store && !response.redirected) {
      void save(cache, pageKey(request), response.clone());
    }
    return response;
  });

  const cached = store ? await cache.match(pageKey(request)) : undefined;
  try {
    // With a cached copy, don't keep the user waiting on a bad connection.
    if (!cached) return await network;
    const response = await Promise.race([network, timeout(NETWORK_TIMEOUT_MS)]);
    // The site is down but this device has the page: that one works.
    return response.status >= 500 ? cached : response;
  } catch {
    if (cached) {
      network.catch(() => undefined);
      return cached;
    }
    return offlineFallback();
  }
}

/* ------------------------------------------------------------ lifecycle */

self.addEventListener("install", (event) => {
  if (!CACHING_ENABLED) return;
  event.waitUntil(
    (async () => {
      // The offline page is essential: without it, install fails and the
      // previous worker stays in charge.
      await precachePage(OFFLINE_URL);
      await Promise.allSettled(
        PRECACHE_PAGES.filter((p) => p !== OFFLINE_URL).map(precachePage),
      );
      const assets = await caches.open(ASSETS_CACHE);
      await Promise.allSettled(PRECACHE_ASSETS.map((url) => assets.add(url)));
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Old caches, including the push-only worker's "cubedev-push-v1".
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith("cubedev-") && !KNOWN_CACHES.includes(name))
          .map((name) => caches.delete(name)),
      );
      // Pages stored by an earlier version need that version's files, which
      // are on their way out. The precached ones were just stored again.
      const pages = await caches.open(PAGES_CACHE);
      for (const key of await pages.keys()) {
        if (!PRECACHE_PAGES.includes(new URL(key.url).pathname)) await pages.delete(key);
      }
      if (!CACHING_ENABLED) {
        await Promise.all(KNOWN_CACHES.map((name) => caches.delete(name)));
      }
      // Take control of open tabs at once, so the first visit already works
      // offline without a reload.
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  if (!CACHING_ENABLED) return;
  const request = event.request;
  const kind = classifyRequest({
    url: request.url,
    method: request.method,
    mode: request.mode,
    isRsc: request.headers.get("RSC") === "1",
    hasRange: request.headers.has("range"),
    origin: self.location.origin,
  });

  if (kind === "static") event.respondWith(staticFile(request));
  else if (kind === "asset") event.respondWith(assetFile(event));
  else if (kind === "page") event.respondWith(networkFirstPage(request, true));
  else if (kind === "page-no-store") event.respondWith(networkFirstPage(request, false));
  // "network": not handled, the browser fetches as usual.
});

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
  } else if (data.type === "GET_VERSION") {
    event.ports[0]?.postMessage({ version: VERSION, caching: CACHING_ENABLED });
  } else if (data.type === "CACHE_URLS" && CACHING_ENABLED && Array.isArray(data.urls)) {
    // Build files the page loaded lazily (cubing.js workers, charts):
    // store them so the same screens work offline next time.
    const own = data.urls.filter((url) => {
      try {
        const parsed = new URL(url, self.location.origin);
        return (
          parsed.origin === self.location.origin &&
          parsed.pathname.startsWith("/_next/static/")
        );
      } catch {
        return false;
      }
    });
    event.waitUntil(cacheStaticUrls(own));
  } else if (data.type === "CACHE_BUILD" && CACHING_ENABLED) {
    // Everything Cube Lab may load on demand (components/pwa/OfflineFiles).
    event.waitUntil(cacheStaticUrls(BUILD_FILES));
  }
});

/* ----------------------------------------------------------------- push */

self.addEventListener("push", (event) => {
  let data = {
    title: "CubeDev",
    body: "You have algorithms due for review!",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    tag: "algorithm-due",
    url: "/cube-lab/algorithm-trainer/practice",
  };

  if (event.data) {
    try {
      data = { ...data, ...event.data.json() };
    } catch {
      const text = event.data.text();
      if (text) data.body = text;
    }
  }

  const options = {
    body: data.body,
    icon: data.icon || "/icons/icon-192.png",
    badge: data.badge || "/icons/icon-192.png",
    tag: data.tag || "cubedev-notification",
    vibrate: [100, 50, 100],
    data: {
      url: data.url || "/cube-lab/algorithm-trainer/practice",
      dateOfArrival: Date.now(),
    },
    actions: [
      { action: "practice", title: "Practice Now" },
      { action: "dismiss", title: "Dismiss" },
    ],
    requireInteraction: false,
  };

  event.waitUntil(self.registration.showNotification(data.title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  if (event.action === "dismiss") return;
  const url = event.notification.data?.url || "/cube-lab/algorithm-trainer/practice";

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client && "navigate" in client) {
          return client.navigate(url).then(() => client.focus());
        }
      }
      if (clients.openWindow) return clients.openWindow(url);
    }),
  );
});

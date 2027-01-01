import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { GET } from "@/app/sw.js/route";
import { OFFLINE_PAGES, worksOffline } from "@/lib/offline/offline-pages";

const SOURCE = readFileSync(
  path.join(process.cwd(), "lib", "pwa", "service-worker.js"),
  "utf8",
);

type Classify = (req: {
  url: string;
  method: string;
  mode: string;
  isRsc: boolean;
  origin: string;
  hasRange?: boolean;
}) => string;

/** Runs the worker script against stubs and returns its pure helpers. */
function loadWorker() {
  const listeners: Record<string, unknown> = {};
  const context = vm.createContext({
    self: {
      addEventListener: (type: string, fn: unknown) => (listeners[type] = fn),
      location: { origin: "https://cubedev.xyz" },
    },
    URL,
    Response,
    caches: {},
    clients: {},
    fetch: () => Promise.reject(new Error("no network in tests")),
    setTimeout,
  });
  vm.runInContext(SOURCE, context);
  return {
    classify: context.classifyRequest as Classify,
    staticUrlsInHtml: context.staticUrlsInHtml as (html: string) => string[],
    listeners,
  };
}

const ORIGIN = "https://cubedev.xyz";
function req(pathname: string, extra: Partial<Parameters<Classify>[0]> = {}) {
  return {
    url: `${ORIGIN}${pathname}`,
    method: "GET",
    mode: "no-cors",
    isRsc: false,
    origin: ORIGIN,
    ...extra,
  };
}

describe("service worker routing", () => {
  const { classify, staticUrlsInHtml, listeners } = loadWorker();

  it("registers the push and caching handlers", () => {
    for (const type of ["install", "activate", "fetch", "message", "push", "notificationclick"]) {
      expect(listeners[type]).toBeTypeOf("function");
    }
  });

  it("caches build files first", () => {
    expect(classify(req("/_next/static/chunks/app.js"))).toBe("static");
    expect(classify(req("/_next/static/media/font.woff2"))).toBe("static");
  });

  it("serves pages network-first, and never stores admin or auth pages", () => {
    expect(classify(req("/cube-lab/timer", { mode: "navigate" }))).toBe("page");
    for (const page of OFFLINE_PAGES) {
      expect(classify(req(page, { mode: "navigate" }))).toBe("page");
    }
    // Any other page is unavailable offline, so it isn't stored.
    for (const page of ["/", "/help", "/cuber", "/contact", "/cube-lab/coach"]) {
      expect(classify(req(page, { mode: "navigate" }))).toBe("page-no-store");
    }
    expect(classify(req("/admin", { mode: "navigate" }))).toBe("page-no-store");
    expect(classify(req("/admin/users", { mode: "navigate" }))).toBe("page-no-store");
    expect(classify(req("/auth/wca/callback?code=x", { mode: "navigate" }))).toBe(
      "page-no-store",
    );
  });

  it("never touches API calls, user data or other sites", () => {
    expect(classify(req("/api/auth/session"))).toBe("network");
    expect(classify(req("/api/auth/session", { mode: "navigate" }))).toBe("network");
    expect(classify(req("/_next/image?url=x"))).toBe("network");
    expect(
      classify({ ...req("/"), url: "https://example.convex.cloud/api/query" }),
    ).toBe("network");
    expect(classify(req("/cube-lab/timer", { method: "POST", mode: "navigate" }))).toBe(
      "network",
    );
  });

  it("leaves React Server Component payloads to the network", () => {
    expect(classify(req("/cube-lab/coach", { isRsc: true }))).toBe("network");
    expect(classify(req("/cube-lab/coach?_rsc=abc"))).toBe("network");
  });

  it("leaves partial (range) requests to the browser", () => {
    expect(classify(req("/sounds/competition/applause-long.mp3", { hasRange: true }))).toBe(
      "network",
    );
  });

  it("keeps the site's logo in every size, but not other people's pictures", () => {
    expect(classify(req("/_next/image?url=%2Fcubedev_logo.png&w=64&q=75"))).toBe("asset");
    expect(
      classify(req("/_next/image?url=https%3A%2F%2Favatars.worldcubeassociation.org%2Fa&w=64")),
    ).toBe("network");
  });

  it("caches icons and sounds", () => {
    expect(classify(req("/icons/icon-192.png"))).toBe("asset");
    expect(classify(req("/sounds/competition/applause-long.mp3"))).toBe("asset");
    expect(classify(req("/manifest.webmanifest"))).toBe("asset");
    expect(classify(req("/sw.js"))).toBe("network");
  });

  it("finds the build files a page boots with", () => {
    const html = `<link rel="stylesheet" href="/_next/static/css/app.css"/>
      <script src="/_next/static/chunks/main.js" async></script>
      <script>self.__next_f.push([1,"/_next/static/chunks/lazy.js"])</script>
      <img src="/icons/icon-192.png">`;
    expect(staticUrlsInHtml(html).sort()).toEqual([
      "/_next/static/chunks/lazy.js",
      "/_next/static/chunks/main.js",
      "/_next/static/css/app.css",
    ]);
  });
});

describe("worksOffline", () => {
  it("knows the offline pages with a query, and nothing above or beside them", () => {
    expect(worksOffline("/cube-lab/algorithm-trainer/practice?mode=due")).toBe(true);
    expect(worksOffline("/me/")).toBe(true);
    expect(worksOffline("/cube-lab/algorithm-trainer")).toBe(false);
    expect(worksOffline("/")).toBe(false);
    expect(worksOffline("/cuber/2022TEST01")).toBe(false);
  });
});

describe("GET /sw.js", () => {
  it("serves the worker with its version filled in and no HTTP caching", async () => {
    const response = await GET();
    const body = await response.text();
    expect(response.headers.get("Content-Type")).toContain("javascript");
    expect(response.headers.get("Cache-Control")).toContain("no-cache");
    expect(response.headers.get("Service-Worker-Allowed")).toBe("/");
    expect(body).not.toContain("__CUBEDEV_SW_VERSION__");
    expect(body).not.toContain("__CUBEDEV_SW_CACHING__");
    // Push keeps working for existing subscriptions
    expect(body).toContain('addEventListener("push"');
  });
});

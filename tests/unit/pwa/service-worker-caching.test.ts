/**
 * Runs the real worker script against an in-memory Cache API: what it answers
 * with when the network, the server or the device's storage lets it down.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

const ORIGIN = "https://cubedev.xyz";
const SOURCE = readFileSync(
  path.join(process.cwd(), "lib", "pwa", "service-worker.js"),
  "utf8",
);

type Net = (url: string) => Response | Promise<Response>;

function startWorker(network: Net, { files = [] as string[], full = false } = {}) {
  const stores = new Map<string, Map<string, Response>>();
  const urlOf = (key: string | { url: string }) =>
    new URL(typeof key === "string" ? key : key.url, ORIGIN).href;
  const open = async (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name)!;
    return {
      match: async (key: string | { url: string }, options?: { ignoreSearch?: boolean }) => {
        const wanted = new URL(urlOf(key));
        for (const [url, response] of store) {
          const stored = new URL(url);
          if (stored.pathname !== wanted.pathname) continue;
          if (options?.ignoreSearch || stored.search === wanted.search) return response.clone();
        }
        return undefined;
      },
      put: async (key: string | { url: string }, response: Response) => {
        if (response.status === 206) throw new TypeError("Partial response");
        if (full) throw new DOMException("Full", "QuotaExceededError");
        store.set(urlOf(key), response);
      },
      add: async (key: string) => void store.set(urlOf(key), await network(urlOf(key))),
      keys: async () => [...store.keys()].map((url) => ({ url })),
      delete: async (key: string | { url: string }) => store.delete(urlOf(key)),
    };
  };
  const listeners: Record<string, (event: unknown) => void> = {};
  const fetcher = vi.fn(async (input: string | { url: string }) => {
    const response = await network(urlOf(input));
    Object.defineProperty(response, "type", { value: "basic" });
    // clone() would lose the type a real network response keeps.
    const clone = response.clone.bind(response);
    response.clone = () => Object.defineProperty(clone(), "type", { value: "basic" });
    return response;
  });
  const context = vm.createContext({
    self: {
      addEventListener: (type: string, fn: (event: unknown) => void) => (listeners[type] = fn),
      location: { origin: ORIGIN },
      clients: { claim: async () => {} },
    },
    URL,
    Response,
    caches: {
      open,
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
      match: async (key: string, { cacheName }: { cacheName: string }) =>
        (await open(cacheName)).match(key),
    },
    clients: {},
    fetch: fetcher,
    setTimeout,
    console,
  });
  vm.runInContext(
    SOURCE.replace("__CUBEDEV_SW_CACHING__", "true").replace(
      "/*__CUBEDEV_SW_FILES__*/ []",
      JSON.stringify(files),
    ),
    context,
  );

  const dispatch = async (type: string, event: Record<string, unknown> = {}) => {
    const waits: Promise<unknown>[] = [];
    listeners[type]({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  };
  return {
    fetcher,
    open,
    dispatch,
    paths: async (name: string) =>
      (await (await open(name)).keys()).map(({ url }) => new URL(url).pathname),
    /** The worker's answer, or "browser" if it leaves the request alone. */
    get: async (
      target: string,
      { mode = "no-cors", headers = {} as Record<string, string> } = {},
    ): Promise<Response | "browser"> => {
      let answer: Response | Promise<Response> | "browser" = "browser";
      const waits: Promise<unknown>[] = [];
      listeners.fetch({
        request: { url: ORIGIN + target, method: "GET", mode, headers: new Headers(headers) },
        respondWith: (r: Promise<Response>) => (answer = r),
        waitUntil: (p: Promise<unknown>) => waits.push(p),
      });
      const response = await answer;
      await Promise.all(waits);
      await new Promise((resolve) => setTimeout(resolve, 0));
      return response;
    },
  };
}

const text = async (r: Response | "browser") => (r === "browser" ? r : await r.text());

describe("service worker answers", () => {
  it("still returns files when storage is full", async () => {
    const worker = startWorker(() => new Response("code"), { full: true });
    expect(await text(await worker.get("/_next/static/chunks/a.js"))).toBe("code");
    expect(await text(await worker.get("/icons/icon-192.png"))).toBe("code");
    expect(await text(await worker.get("/cube-lab/timer", { mode: "navigate" }))).toBe("code");
  });

  it("leaves audio range requests to the browser", async () => {
    const worker = startWorker(() => new Response("part", { status: 206 }));
    expect(
      await worker.get("/sounds/competition/gasp.mp3", { headers: { range: "bytes=0-" } }),
    ).toBe("browser");
    // Even an unexpected partial answer is passed on, not stored.
    expect(await text(await worker.get("/sounds/competition/gasp.mp3"))).toBe("part");
    expect(await worker.paths("cubedev-assets")).toEqual([]);
  });

  it("prefers the saved page to a server error", async () => {
    let status = 200;
    const worker = startWorker(() => new Response(status === 200 ? "timer" : "bad gateway", { status }));
    await worker.get("/cube-lab/timer", { mode: "navigate" });
    status = 502;
    expect(await text(await worker.get("/cube-lab/timer", { mode: "navigate" }))).toBe("timer");
    // Nothing saved: the error is the honest answer.
    expect(await text(await worker.get("/help", { mode: "navigate" }))).toBe("bad gateway");
  });

  it("shows the logo offline in a size it never loaded", async () => {
    let online = true;
    const worker = startWorker((url) => {
      if (!online) throw new TypeError("offline");
      return new Response(new URL(url).pathname);
    });
    await worker.dispatch("install");
    online = false;
    const logo = await worker.get("/_next/image?url=%2Fcubedev_logo_green.png&w=64&q=75");
    expect(await text(logo)).toBe("/cubedev_logo.png");
  });

  it("refreshes icons in the background, so a new one appears next time", async () => {
    let version = "old";
    const worker = startWorker(() => new Response(version));
    await worker.get("/icons/icon-192.png");
    version = "new";
    expect(await text(await worker.get("/icons/icon-192.png"))).toBe("old");
    expect(await text(await worker.get("/icons/icon-192.png"))).toBe("new");
  });
});

describe("storing the whole build", () => {
  const files = Array.from({ length: 20 }, (_, i) => `/_next/static/chunks/${i}.js`);

  it("downloads what is missing, once, and serves it offline", async () => {
    let online = true;
    const worker = startWorker(
      () => {
        if (!online) throw new TypeError("offline");
        return new Response("code");
      },
      { files },
    );
    await worker.dispatch("message", { data: { type: "CACHE_BUILD" } });
    await worker.dispatch("message", { data: { type: "CACHE_BUILD" } });
    expect(worker.fetcher).toHaveBeenCalledTimes(20);
    online = false;
    expect(await text(await worker.get("/_next/static/chunks/7.js?dpl=abc"))).toBe("code");
  });

  it("trims other builds' files, never this one's", async () => {
    const worker = startWorker(() => new Response("code"), { files });
    // This build's files are the oldest entries: unchanged since long ago.
    await worker.dispatch("message", { data: { type: "CACHE_BUILD" } });
    const old = Array.from({ length: 620 }, (_, i) => `/_next/static/chunks/old-${i}.js`);
    await worker.dispatch("message", { data: { type: "CACHE_URLS", urls: old } });
    const kept = await worker.paths("cubedev-static");
    expect(kept).toHaveLength(600);
    expect(kept).toEqual(expect.arrayContaining(files));
  });
});

describe("taking over from an earlier version", () => {
  it("drops pages that need the earlier version's files", async () => {
    const worker = startWorker(() => new Response("page"));
    await (await worker.open("cubedev-pages")).put("/cube-lab/coach", new Response("old"));
    await worker.dispatch("install");
    await worker.dispatch("activate");
    const pages = await worker.paths("cubedev-pages");
    expect(pages).toEqual(
      expect.arrayContaining(["/offline", "/cube-lab/timer", "/me", "/wca-tools/average-calculator"]),
    );
    expect(pages).not.toContain("/cube-lab/coach");
  });
});

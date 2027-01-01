/**
 * Serves the service worker at /sw.js (the URL and scope push subscriptions
 * were created with, so they keep working).
 *
 * Generated rather than a static file so every deploy produces a different
 * script: browsers only install a new worker when its bytes change.
 * The source is lib/pwa/service-worker.js.
 */
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-static";

/** Changes with every build; the commit on Vercel. */
function buildVersion(): string {
  return (
    process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ??
    process.env.NEXT_PUBLIC_BUILD_ID ??
    `build-${Date.now().toString(36)}`
  );
}

/** Caching is off in development, where it would serve stale hot-reload files. */
function cachingEnabled(): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.NEXT_PUBLIC_ENABLE_SW_CACHING === "true"
  );
}

/**
 * This build's files, as the browser asks for them. The route is prerendered
 * at the end of the build, when they have all been written. Source maps and
 * the build manifests the pages router uses aren't needed offline.
 */
async function buildFiles(): Promise<string[]> {
  if (!cachingEnabled()) return [];
  const root = path.join(process.cwd(), ".next", "static");
  try {
    const entries = await readdir(root, { recursive: true, withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && /\.(js|css|woff2?|wasm)$/.test(entry.name))
      .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)))
      .map((file) => file.split(path.sep).join("/"))
      .filter((file) => !/_(build|ssg)Manifest\.js$|_clientMiddlewareManifest\.js$/.test(file))
      .map((file) => `/_next/static/${file.split("/").map(encodeURIComponent).join("/")}`)
      .sort();
  } catch (error) {
    // Pages still work offline after a visit; only unvisited parts won't.
    console.warn("Service worker: build files not listed", error);
    return [];
  }
}

export async function GET() {
  const source = await readFile(
    path.join(process.cwd(), "lib", "pwa", "service-worker.js"),
    "utf8",
  );
  const files = JSON.stringify(await buildFiles());
  const script = source
    .replace("__CUBEDEV_SW_VERSION__", buildVersion())
    .replace("__CUBEDEV_SW_CACHING__", String(cachingEnabled()))
    .replace("/*__CUBEDEV_SW_FILES__*/ []", () => files);

  return new Response(script, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      // Always revalidate, so a new deploy's worker is found promptly.
      "Cache-Control": "no-cache, max-age=0, must-revalidate",
      "Service-Worker-Allowed": "/",
    },
  });
}

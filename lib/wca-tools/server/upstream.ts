import { fetchWithTimeout } from "@/lib/fetch-with-timeout";

/**
 * JSON fetches to upstream data sources (WCA API, unofficial WCA REST API).
 * Identical concurrent requests share one fetch, and the number of requests
 * in flight is capped so a burst of lookups can't flood upstream.
 */

export class UpstreamError extends Error {
  constructor(
    /** Upstream HTTP status, or 0 for a network failure, timeout or bad JSON. */
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "UpstreamError";
  }
}

export interface UpstreamResponse {
  status: number;
  /** Parsed JSON body for 2xx responses, null otherwise. */
  data: unknown;
}

const USER_AGENT = "CubeDev-WCA-Tools/1.0";
const MAX_IN_FLIGHT = 8;
const TIMEOUT_MS = 12_000;

let inFlight = 0;
const waiting: (() => void)[] = [];
const pending = new Map<string, Promise<UpstreamResponse>>();

async function acquire(): Promise<void> {
  if (inFlight < MAX_IN_FLIGHT) {
    inFlight += 1;
    return;
  }
  // The releasing request hands its slot straight to us.
  await new Promise<void>((resolve) => waiting.push(resolve));
}

function release(): void {
  const next = waiting.shift();
  if (next) next();
  else inFlight -= 1;
}

async function doFetch(url: string): Promise<UpstreamResponse> {
  await acquire();
  try {
    let response: Response;
    try {
      response = await fetchWithTimeout(url, {
        headers: { Accept: "application/json", "User-Agent": USER_AGENT },
        cache: "no-store",
        timeoutMs: TIMEOUT_MS,
      });
    } catch (error) {
      throw new UpstreamError(
        0,
        error instanceof Error ? error.message : "Network error",
      );
    }
    if (!response.ok) {
      // Drain the body so the connection can be reused.
      await response.body?.cancel().catch(() => undefined);
      return { status: response.status, data: null };
    }
    try {
      return { status: response.status, data: await response.json() };
    } catch {
      throw new UpstreamError(0, "Upstream returned invalid JSON");
    }
  } finally {
    release();
  }
}

/** GET a JSON document. Rejects only for network errors or invalid JSON. */
export function fetchUpstreamJson(url: string): Promise<UpstreamResponse> {
  const existing = pending.get(url);
  if (existing) return existing;
  const request = doFetch(url).finally(() => pending.delete(url));
  pending.set(url, request);
  return request;
}

/** Maps over items with at most `limit` tasks running at once. */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

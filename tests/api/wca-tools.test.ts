import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/fetch-with-timeout", () => ({
  fetchWithTimeout: vi.fn(),
}));

import { fetchWithTimeout } from "@/lib/fetch-with-timeout";
import { GET as getPerson } from "@/app/api/wca-tools/person/[wcaId]/route";
import { GET as getCompetitions } from "@/app/api/wca-tools/person/[wcaId]/competitions/route";
import { GET as getResults } from "@/app/api/wca-tools/person/[wcaId]/results/route";
import { GET as getRecords } from "@/app/api/wca-tools/records/route";
import { GET as getRankTotals } from "@/app/api/wca-tools/rank-totals/route";
import { clearToolCache } from "@/lib/wca-tools/server/service";
import {
  competitionsFixture,
  personFixture,
  recordsFixture,
  resultsFixture,
} from "../fixtures/wca-tools";
import { jsonRequest } from "../setup/api";

const fetchMock = vi.mocked(fetchWithTimeout);

let ipCounter = 0;
/** A fresh client IP per call, so rate limits only apply where a test wants them. */
const freshIp = () => `10.20.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

function personRequest(wcaId: string, suffix = "", ip = freshIp()) {
  return [
    jsonRequest(`http://localhost/api/wca-tools/person/${wcaId}${suffix}`, {
      headers: { "x-forwarded-for": ip },
    }),
    { params: Promise.resolve({ wcaId }) },
  ] as const;
}

function plainRequest(url: string, ip = freshIp()) {
  return jsonRequest(url, { headers: { "x-forwarded-for": ip } });
}

async function errorCode(res: Response) {
  const body = (await res.json()) as { error: { code: string } };
  return body.error.code;
}

beforeEach(() => {
  fetchMock.mockReset();
  clearToolCache();
});

describe("GET /api/wca-tools/person/[wcaId]", () => {
  it("rejects invalid IDs without calling upstream", async () => {
    for (const id of ["not-an-id", "../records", "2009ZEMD0", "2009ZEMD011"]) {
      const res = await getPerson(...personRequest(id));
      expect(res.status).toBe(400);
      expect(await errorCode(res)).toBe("invalid_input");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns a normalized profile and cache headers", async () => {
    fetchMock.mockResolvedValue(json(personFixture));
    const res = await getPerson(...personRequest("2009zemd01"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=3600");
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.wcaId).toBe("2009ZEMD01");
    expect(body).not.toHaveProperty("medals");
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://www.worldcubeassociation.org/api/v0/persons/2009ZEMD01",
    );
  });

  it("serves repeat lookups from the server cache", async () => {
    fetchMock.mockImplementation(async () => json(personFixture));
    await getPerson(...personRequest("2009ZEMD01"));
    await getPerson(...personRequest("2009ZEMD01"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("maps an upstream 404 to not_found", async () => {
    fetchMock.mockResolvedValue(json({ error: "not found" }, 404));
    const res = await getPerson(...personRequest("2099ABCD01"));
    expect(res.status).toBe(404);
    expect(await errorCode(res)).toBe("not_found");
  });

  it("returns 502 for upstream errors, bad JSON and malformed payloads", async () => {
    fetchMock.mockResolvedValueOnce(json({}, 500));
    expect((await getPerson(...personRequest("2009ZEMD01"))).status).toBe(502);
    fetchMock.mockResolvedValueOnce(new Response("not-json", { status: 200 }));
    expect((await getPerson(...personRequest("2009ZEMD01"))).status).toBe(502);
    fetchMock.mockResolvedValueOnce(json({ person: { name: "x" } }));
    expect((await getPerson(...personRequest("2009ZEMD01"))).status).toBe(502);
    fetchMock.mockRejectedValueOnce(new Error("Request timed out after 12000ms"));
    const res = await getPerson(...personRequest("2009ZEMD01"));
    expect(res.status).toBe(502);
    expect(await errorCode(res)).toBe("upstream_error");
  });

  it("rate-limits per IP", async () => {
    fetchMock.mockImplementation(async () => json(personFixture));
    const ip = freshIp();
    let last: Response | null = null;
    for (let i = 0; i < 61; i++) {
      last = await getPerson(...personRequest("2009ZEMD01", "", ip));
    }
    expect(last?.status).toBe(429);
    expect(last?.headers.get("Retry-After")).toBeTruthy();
    expect(await errorCode(last as Response)).toBe("rate_limited");
  });
});

describe("GET competitions and results", () => {
  it("returns trimmed competitions", async () => {
    fetchMock.mockResolvedValue(json(competitionsFixture));
    const res = await getCompetitions(...personRequest("2009ZEMD01", "/competitions"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as unknown[];
    expect(body).toHaveLength(1);
    expect(JSON.stringify(body)).not.toContain("hidden@example.com");
  });

  it("returns trimmed results without attempts", async () => {
    fetchMock.mockResolvedValue(json(resultsFixture));
    const res = await getResults(...personRequest("2009ZEMD01", "/results"));
    const body = (await res.json()) as Record<string, unknown>[];
    expect(body).toHaveLength(2);
    expect(body[0]).not.toHaveProperty("attempts");
  });
});

describe("GET /api/wca-tools/records", () => {
  it("returns normalized records", async () => {
    fetchMock.mockResolvedValue(json(recordsFixture));
    const res = await getRecords(plainRequest("http://localhost/api/wca-tools/records"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { world: Record<string, unknown> };
    expect(body.world["333"]).toEqual({ single: 251, average: 351 });
  });
});

describe("GET /api/wca-tools/rank-totals", () => {
  const url = (query: string) => `http://localhost/api/wca-tools/rank-totals?${query}`;

  it("validates scope and type", async () => {
    for (const query of [
      "scope=galaxy&type=single",
      "scope=continent:atlantis&type=single",
      "scope=country:usa&type=single",
      "scope=world&type=mean",
      "type=single",
    ]) {
      const res = await getRankTotals(plainRequest(url(query)));
      expect(res.status, query).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("collects totals, treating a missing file as nobody ranked", async () => {
    fetchMock.mockImplementation(async (input) => {
      const target = String(input);
      if (target.endsWith("/555bf.json")) return json({ message: "Not Found" }, 404);
      return json({ pagination: { page: 1, size: 1000 }, total: 1234, items: [] });
    });
    const res = await getRankTotals(plainRequest(url("scope=country:AU&type=average")));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { totals: Record<string, number>; missing: string[] };
    expect(body.missing).toEqual([]);
    expect(body.totals["333"]).toBe(1234);
    expect(body.totals["555bf"]).toBe(0);
    expect(body.totals).not.toHaveProperty("333mbf");
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=86400");
    const requested = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(requested).toContain(
      "https://raw.githubusercontent.com/robiningelbrecht/wca-rest-api/v1/rank/AU/average/333.json",
    );
  });

  it("reports events it couldn't fetch and caches briefly", async () => {
    fetchMock.mockImplementation(async (input) => {
      if (String(input).endsWith("/333.json")) throw new Error("network down");
      return json({ total: 10 });
    });
    const res = await getRankTotals(plainRequest(url("scope=continent:europe&type=single")));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { missing: string[] };
    expect(body.missing).toEqual(["333"]);
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=300");
  });

  it("returns 502 when every count fails", async () => {
    fetchMock.mockResolvedValue(json({}, 500));
    const res = await getRankTotals(plainRequest(url("scope=world&type=single")));
    expect(res.status).toBe(502);
  });

  it("has its own, stricter rate limit", async () => {
    fetchMock.mockImplementation(async () => json({ total: 1 }));
    const ip = freshIp();
    let last: Response | null = null;
    for (let i = 0; i < 21; i++) {
      last = await getRankTotals(plainRequest(url("scope=world&type=single"), ip));
    }
    expect(last?.status).toBe(429);
  });
});

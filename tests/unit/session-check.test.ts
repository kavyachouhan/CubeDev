import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cancelPendingSignOut, checkSession, endServerSession } from "@/lib/session-check";

const store = new Map<string, string>();
const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const location = { pathname: "/cube-lab/timer" };

beforeEach(() => {
  store.clear();
  fetcher.mockReset();
  location.pathname = "/cube-lab/timer";
  vi.stubGlobal("fetch", fetcher);
  vi.stubGlobal("location", location);
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

const signedIn = () => Response.json({ user: { convexId: "u1" } });

describe("checkSession", () => {
  it("takes only a 401 as signed out", async () => {
    fetcher.mockResolvedValueOnce(new Response("{}", { status: 401 }));
    expect(await checkSession()).toEqual({ status: "signed-out" });
    fetcher.mockResolvedValueOnce(new Response("oops", { status: 503 }));
    expect(await checkSession()).toEqual({ status: "unknown" });
    fetcher.mockRejectedValueOnce(new TypeError("offline"));
    expect(await checkSession()).toEqual({ status: "unknown" });
    fetcher.mockResolvedValueOnce(signedIn());
    expect(await checkSession()).toMatchObject({ status: "signed-in", user: { convexId: "u1" } });
  });

  it("gives up on a connection that never answers", async () => {
    fetcher.mockResolvedValueOnce(signedIn());
    await checkSession();
    expect(fetcher.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
  });
});

describe("signing out offline", () => {
  it("stays signed out, and ends the session once the server can be reached", async () => {
    fetcher.mockRejectedValueOnce(new TypeError("offline"));
    await endServerSession();

    // Next visit, online: the old cookie is still valid, but isn't used.
    fetcher.mockResolvedValueOnce(Response.json({ success: true }));
    expect(await checkSession()).toEqual({ status: "signed-out" });
    expect(fetcher.mock.calls[1][1]?.method).toBe("DELETE");

    // Done: later visits ask as usual.
    fetcher.mockResolvedValueOnce(signedIn());
    expect((await checkSession()).status).toBe("signed-in");
  });

  it("doesn't end the session a new sign-in is creating", async () => {
    fetcher.mockRejectedValueOnce(new TypeError("offline"));
    await endServerSession();
    location.pathname = "/auth/wca/callback";
    expect(await checkSession()).toEqual({ status: "signed-out" });
    expect(fetcher).toHaveBeenCalledTimes(1);

    cancelPendingSignOut();
    fetcher.mockResolvedValueOnce(signedIn());
    expect((await checkSession()).status).toBe("signed-in");
  });
});

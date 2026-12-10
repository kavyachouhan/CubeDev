import { describe, expect, it } from "vitest";
import { isRouteTargeted, isValidRoutePattern, matchRoute } from "@/lib/feedback/routes";
import { getFormLifecycle } from "@/lib/feedback/lifecycle";
import {
  GLOBAL_PROMPT_GAP_DAYS,
  selectPassiveForm,
  selectPromptForm,
  type EligibleForm,
  type PromptContext,
} from "@/lib/feedback/eligibility";
import { DAY_MS, DEFAULT_DISPLAY, type FormDisplay } from "@/lib/feedback/types";

const NOW = Date.UTC(2026, 10, 24, 12);

function form(
  id: string,
  overrides: Omit<Partial<EligibleForm>, "display"> & { display?: Partial<FormDisplay> } = {},
): EligibleForm {
  return {
    _id: id,
    status: "active",
    priority: 10,
    updatedAt: 1,
    schedule: {},
    targeting: { audience: "all", includeRoutes: [], excludeRoutes: [] },
    ...overrides,
    display: { ...DEFAULT_DISPLAY, delaySeconds: 60, minPageViews: 1, ...overrides.display },
  };
}

function ctx(overrides: Partial<PromptContext> = {}): PromptContext {
  return {
    pathname: "/about",
    isSignedIn: false,
    now: NOW,
    stateByForm: {},
    sessionPromptCount: 0,
    engagedSeconds: 600,
    pageViews: 5,
    ...overrides,
  };
}

describe("route matching", () => {
  it("handles wildcard, exact and segment-aware prefix patterns", () => {
    expect(matchRoute("*", "/anything")).toBe(true);
    expect(matchRoute("/about", "/about")).toBe(true);
    expect(matchRoute("/about", "/about/")).toBe(true);
    expect(matchRoute("/about", "/about/team")).toBe(false);
    expect(matchRoute("/cube-lab/*", "/cube-lab")).toBe(true);
    expect(matchRoute("/cube-lab/*", "/cube-lab/timer")).toBe(true);
    expect(matchRoute("/cube-lab/*", "/cube-labs")).toBe(false);
    expect(matchRoute("/about", "/about?x=1")).toBe(true);
  });

  it("lets excludes win and always excludes admin and auth", () => {
    const t = { includeRoutes: ["/cube-lab/*"], excludeRoutes: ["/cube-lab/timer"] };
    expect(isRouteTargeted(t, "/cube-lab/statistics")).toBe(true);
    expect(isRouteTargeted(t, "/cube-lab/timer")).toBe(false);
    expect(isRouteTargeted(t, "/about")).toBe(false);
    expect(isRouteTargeted({ includeRoutes: [], excludeRoutes: [] }, "/admin/feedback")).toBe(false);
    expect(isRouteTargeted({ includeRoutes: ["*"], excludeRoutes: [] }, "/auth/callback")).toBe(false);
  });

  it("validates patterns", () => {
    expect(isValidRoutePattern("/cube-lab/*")).toBe(true);
    expect(isValidRoutePattern("*")).toBe(true);
    expect(isValidRoutePattern("cube-lab")).toBe(false);
    expect(isValidRoutePattern("/a/*/b")).toBe(false);
    expect(isValidRoutePattern("/<script>")).toBe(false);
  });
});

describe("lifecycle", () => {
  it("combines status with the schedule boundaries", () => {
    const schedule = { startsAt: NOW, endsAt: NOW + DAY_MS };
    expect(getFormLifecycle({ status: "draft", schedule }, NOW)).toBe("draft");
    expect(getFormLifecycle({ status: "inactive", schedule }, NOW)).toBe("inactive");
    expect(getFormLifecycle({ status: "active", schedule }, NOW - 1)).toBe("scheduled");
    expect(getFormLifecycle({ status: "active", schedule }, NOW)).toBe("active");
    expect(getFormLifecycle({ status: "active", schedule }, NOW + DAY_MS)).toBe("expired");
    expect(getFormLifecycle({ status: "active", schedule: {} }, NOW)).toBe("active");
  });
});

describe("selectPromptForm", () => {
  it("returns the single highest-priority eligible form", () => {
    const forms = [form("low", { priority: 1 }), form("high", { priority: 50 }), form("mid", { priority: 20 })];
    expect(selectPromptForm(forms, ctx())?._id).toBe("high");
  });

  it("breaks priority ties by oldest update", () => {
    const forms = [form("newer", { updatedAt: 20 }), form("older", { updatedAt: 10 })];
    expect(selectPromptForm(forms, ctx())?._id).toBe("older");
  });

  it("never prompts passive-only forms", () => {
    expect(selectPromptForm([form("p", { display: { mode: "passive" } })], ctx())).toBeNull();
  });

  it("allows one prompt per session and enforces the global gap", () => {
    const forms = [form("a")];
    expect(selectPromptForm(forms, ctx({ sessionPromptCount: 1 }))).toBeNull();
    expect(selectPromptForm(forms, ctx({ lastPromptAt: NOW - DAY_MS }))).toBeNull();
    expect(
      selectPromptForm(forms, ctx({ lastPromptAt: NOW - GLOBAL_PROMPT_GAP_DAYS * DAY_MS }))?._id,
    ).toBe("a");
  });

  it("waits for engaged time and page views without letting a lower form jump the queue", () => {
    const forms = [form("slow", { priority: 50, display: { delaySeconds: 300 } }), form("fast", { priority: 1, display: { delaySeconds: 0 } })];
    expect(selectPromptForm(forms, ctx({ engagedSeconds: 100 }))).toBeNull();
    expect(selectPromptForm(forms, ctx({ engagedSeconds: 300 }))?._id).toBe("slow");
    expect(selectPromptForm([form("a", { display: { minPageViews: 3 } })], ctx({ pageViews: 2 }))).toBeNull();
  });

  it("respects dismissal cooldown and the dismissal cap", () => {
    const f = form("a", { display: { dismissCooldownDays: 14, maxDismissals: 2 } });
    const recent = { dismissCount: 1, lastDismissedAt: NOW - 3 * DAY_MS };
    const old = { dismissCount: 1, lastDismissedAt: NOW - 20 * DAY_MS };
    const capped = { dismissCount: 2, lastDismissedAt: NOW - 200 * DAY_MS };
    expect(selectPromptForm([f], ctx({ stateByForm: { a: recent } }))).toBeNull();
    expect(selectPromptForm([f], ctx({ stateByForm: { a: old } }))?._id).toBe("a");
    expect(selectPromptForm([f], ctx({ stateByForm: { a: capped } }))).toBeNull();
  });

  it("falls through to the next form when the top one is blocked", () => {
    const forms = [form("top", { priority: 50 }), form("next", { priority: 1 })];
    const state = { top: { dismissCount: 1, lastDismissedAt: NOW - DAY_MS } };
    expect(selectPromptForm(forms, ctx({ stateByForm: state }))?._id).toBe("next");
  });

  it("applies after-submit rules", () => {
    const once = form("a", { display: { afterSubmit: "never_again" } });
    const cool = form("b", { display: { afterSubmit: "cooldown", resubmitCooldownDays: 30 } });
    const submitted = (days: number) => ({ dismissCount: 0, submittedAt: NOW - days * DAY_MS });
    expect(selectPromptForm([once], ctx({ stateByForm: { a: submitted(400) } }))).toBeNull();
    expect(selectPromptForm([cool], ctx({ stateByForm: { b: submitted(10) } }))).toBeNull();
    expect(selectPromptForm([cool], ctx({ stateByForm: { b: submitted(31) } }))?._id).toBe("b");
  });

  it("filters by audience, route and schedule", () => {
    const signedIn = form("in", { targeting: { audience: "signed_in", includeRoutes: [], excludeRoutes: [] } });
    expect(selectPromptForm([signedIn], ctx({ isSignedIn: false }))).toBeNull();
    expect(selectPromptForm([signedIn], ctx({ isSignedIn: true }))?._id).toBe("in");

    const routed = form("r", { targeting: { audience: "all", includeRoutes: ["/wca-tools/*"], excludeRoutes: [] } });
    expect(selectPromptForm([routed], ctx({ pathname: "/about" }))).toBeNull();
    expect(selectPromptForm([routed], ctx({ pathname: "/wca-tools/psych" }))?._id).toBe("r");

    const expired = form("e", { schedule: { endsAt: NOW - 1 } });
    expect(selectPromptForm([expired], ctx())).toBeNull();
  });
});

describe("selectPassiveForm", () => {
  it("ignores prompt-only forms and dismissals but respects submissions", () => {
    const forms = [form("prompt", { priority: 99, display: { mode: "prompt" } }), form("both", { display: { mode: "both" } })];
    const dismissed = { both: { dismissCount: 10, lastDismissedAt: NOW } };
    expect(selectPassiveForm(forms, { pathname: "/", isSignedIn: false, now: NOW, stateByForm: dismissed })?._id).toBe("both");

    const once = form("once", { display: { mode: "passive", afterSubmit: "never_again" } });
    expect(
      selectPassiveForm([once], { pathname: "/", isSignedIn: false, now: NOW, stateByForm: { once: { dismissCount: 0, submittedAt: NOW - 1 } } }),
    ).toBeNull();
  });

  it("filters by placement and defaults to account menus and footer", () => {
    const ctx = { pathname: "/", isSignedIn: true, now: NOW, stateByForm: {} };
    const legacy = form("legacy", { display: { mode: "passive", placements: undefined } });
    expect(selectPassiveForm([legacy], ctx, "userMenu")?._id).toBe("legacy");
    expect(selectPassiveForm([legacy], ctx, "footer")?._id).toBe("legacy");
    expect(selectPassiveForm([legacy], ctx, "header")).toBeNull();
    expect(selectPassiveForm([legacy], ctx, "sidebar")).toBeNull();

    const sidebarOnly = form("side", {
      priority: 1,
      display: { mode: "both", placements: { header: false, sidebar: true, userMenu: false, footer: false } },
    });
    expect(selectPassiveForm([legacy, sidebarOnly], ctx, "sidebar")?._id).toBe("side");
    // Without a placement, any on-request form qualifies (highest priority first).
    expect(selectPassiveForm([legacy, sidebarOnly], ctx)?._id).toBe("legacy");
  });

  it("is never offered on admin routes", () => {
    expect(selectPassiveForm([form("a")], { pathname: "/admin", isSignedIn: true, now: NOW, stateByForm: {} })).toBeNull();
  });
});

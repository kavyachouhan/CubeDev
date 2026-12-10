import type { FormTargeting } from "./types";

/**
 * Routes where feedback is never auto-prompted or offered, regardless of
 * configuration: admin tooling and the auth handshake.
 */
export const ALWAYS_EXCLUDED_ROUTES = ["/admin/*", "/auth/*", "/api/*"];

const PATTERN_RE = /^(\*|\/[A-Za-z0-9\-._~%/[\]]*(\/\*)?)$/;

/** True when the pattern is "*", an exact path, or a "/prefix/*" path. */
export function isValidRoutePattern(pattern: string): boolean {
  return pattern.length <= 200 && PATTERN_RE.test(pattern);
}

function normalizePath(pathname: string): string {
  const path = pathname.split(/[?#]/)[0] || "/";
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
}

/**
 * "*" matches everything. "/cube-lab/*" matches "/cube-lab" and anything
 * below it (segment-aware: not "/cube-labs"). Anything else is exact.
 */
export function matchRoute(pattern: string, pathname: string): boolean {
  const path = normalizePath(pathname);
  if (pattern === "*") return true;
  if (pattern.endsWith("/*")) {
    const base = normalizePath(pattern.slice(0, -2) || "/");
    if (base === "/") return true;
    return path === base || path.startsWith(`${base}/`);
  }
  return path === normalizePath(pattern);
}

/** Excludes win over includes; an empty include list means "everywhere". */
export function isRouteTargeted(
  targeting: Pick<FormTargeting, "includeRoutes" | "excludeRoutes">,
  pathname: string,
): boolean {
  const excluded = [...ALWAYS_EXCLUDED_ROUTES, ...targeting.excludeRoutes];
  if (excluded.some((p) => matchRoute(p, pathname))) return false;
  if (targeting.includeRoutes.length === 0) return true;
  return targeting.includeRoutes.some((p) => matchRoute(p, pathname));
}

/**
 * Pages where users are mid-task (solving, live rooms, drills). New forms
 * exclude them by default; admins can remove an entry deliberately.
 */
export const DEFAULT_FOCUS_EXCLUDES = [
  "/cube-lab/timer",
  "/cube-lab/challenges/room/*",
  "/cube-lab/competitions/*",
  "/cube-lab/algorithm-trainer/practice/*",
];

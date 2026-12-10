/**
 * The shared scramble layer. This is the only module that talks to
 * cubing.js's scrambler; every module asks for scrambles by registry event id.
 *
 * cubing.js (0.58.x) notes:
 * - `randomScrambleForEvent(eventId)` takes only an event id; it has no
 *   options or subset scrambles. `scrambleVariants` below is the extension
 *   point for adding CubeDev-built variants later (e.g. 3x3 corners-only from
 *   `random333Pattern` + `experimentalSolve3x3x3IgnoringCenters`).
 * - 2x2 scrambles are random-state and WCA-valid (Regulations 4b3/4b3b) but
 *   use U/F/L/R moves, where TNoodle uses only R/U/F. Both describe the same
 *   set of states; CubeDev keeps cubing.js's output as-is.
 * - Blindfolded and Multi-Blind scrambles end in a random orientation such
 *   as "Fw Dw" or "3Fw' 3Uw'" (Regulation 4b3a). This is intended.
 */

import { getEvent, type EventId } from "./events";

/** Multi-Blind scrambles are stored and passed around one per line. */
export const MULTI_SCRAMBLE_SEPARATOR = "\n";

export interface ScrambleVariant {
  id: string;
  label: string;
  generate: () => Promise<string>;
}

/** Extra scramble types per event. Empty: cubing.js provides none today. */
export const scrambleVariants: Partial<Record<EventId, ScrambleVariant[]>> = {};

async function randomScramble(cubingEventId: string): Promise<string> {
  const { randomScrambleForEvent } = await import("cubing/scramble");
  const alg = await randomScrambleForEvent(cubingEventId);
  return alg.toString();
}

/**
 * One scramble for an event (or event alias). Throws for an unknown event or
 * if cubing.js fails; callers show a retry state instead of a fake scramble.
 */
export async function generateScramble(
  eventId: string,
  options: { variant?: string } = {},
): Promise<string> {
  const event = getEvent(eventId);
  if (!event) throw new Error(`Unknown event: ${eventId}`);
  if (options.variant) {
    const variant = scrambleVariants[event.id]?.find(
      (v) => v.id === options.variant,
    );
    if (!variant) {
      throw new Error(`Unknown scramble variant ${options.variant} for ${event.id}`);
    }
    return variant.generate();
  }
  return randomScramble(event.cubingEventId);
}

/** `count` scrambles for an event, generated in order. */
export async function generateScrambles(
  eventId: string,
  count: number,
): Promise<string[]> {
  const scrambles: string[] = [];
  for (let i = 0; i < count; i++) {
    scrambles.push(await generateScramble(eventId));
  }
  return scrambles;
}

/** Splits a stored scramble into its per-cube scrambles (1 for most events). */
export function splitScrambles(scramble: string): string[] {
  return scramble
    .split(MULTI_SCRAMBLE_SEPARATOR)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function joinScrambles(scrambles: readonly string[]): string {
  return scrambles.join(MULTI_SCRAMBLE_SEPARATOR);
}

/**
 * Whether `next` is `prev` with cubes added or removed at the end: a
 * Multi-Blind cube count change, not a new scramble.
 */
export function isResizedSet(prev: string, next: string): boolean {
  if (!prev || !next || prev === next) return false;
  const a = splitScrambles(prev);
  const b = splitScrambles(next);
  const [shorter, longer] = a.length < b.length ? [a, b] : [b, a];
  return (
    shorter.length > 0 &&
    shorter.length !== longer.length &&
    shorter.every((line, i) => line === longer[i])
  );
}

/**
 * Guards async results so only the most recent request may apply its
 * result: changing event bumps the token, and anything resolving for an
 * older token is dropped.
 */
export function createLatestRequestGuard() {
  let current = 0;
  return {
    /** Start a new request; earlier tokens become stale. */
    next(): number {
      current += 1;
      return current;
    },
    /** Invalidate every outstanding request. */
    cancel(): void {
      current += 1;
    },
    isCurrent(token: number): boolean {
      return token === current;
    },
  };
}

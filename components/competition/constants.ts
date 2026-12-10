/**
 * Competition-simulation conventions that are specific to this module (not
 * WCA event metadata, which lives in lib/cubing/events.ts).
 */

/** Events that usually run three rounds at a competition. */
const MAJOR_EVENTS = new Set(["333", "222", "444", "333oh", "pyram", "skewb"]);

/**
 * Fallback round count when a competition's WCIF has none: major events get
 * three rounds, everything else two.
 */
export function defaultRoundCount(eventId: string): number {
  return MAJOR_EVENTS.has(eventId) ? 3 : 2;
}

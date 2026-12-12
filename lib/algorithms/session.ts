/** Order of cards within one practice session. */

/** Other cards shown before a card that must be recalled again today. */
export const REPEAT_GAP = 3;

export interface SessionCard {
  key: string;
  /** New algorithms are introduced once before they are tested. */
  phase: "intro" | "recall";
}

/**
 * Each introduction is followed by its first test one card later (see
 * advanceSession), so introductions never pile up.
 */
export function buildSession(items: Array<{ key: string; isNew: boolean }>): SessionCard[] {
  return items.map((item) => ({ key: item.key, phase: item.isNew ? "intro" : "recall" }));
}

/** Removes the current card, bringing it back after a short gap if it's still due today. */
export function advanceSession(queue: SessionCard[], repeat: boolean): SessionCard[] {
  const [current, ...rest] = queue;
  if (!current || !repeat) return rest;
  // After an introduction the first test should follow sooner.
  const gap = Math.min(current.phase === "intro" ? 1 : REPEAT_GAP, rest.length);
  return [...rest.slice(0, gap), { key: current.key, phase: "recall" }, ...rest.slice(gap)];
}

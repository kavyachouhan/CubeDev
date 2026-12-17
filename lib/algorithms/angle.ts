/**
 * The angle a case is shown from in a recall card. In a solve, a last-layer
 * case turns up at any of four angles, and the layers below can sit at any of
 * four turns from it. Drawing it the same way every time trains recognition of
 * one picture, so recall cards turn it at random.
 */

/** 3x3 sets whose cases can be met at any angle of the top layer. */
const LAST_LAYER_SETS = new Set(["oll", "pll", "coll", "zbll"]);

const TURNS = ["", "U", "U2", "U'"] as const;
type Turn = (typeof TURNS)[number];

export interface CaseAngle {
  /** The turn that brings the case to the user's algorithm. Empty when none is needed. */
  auf: Turn;
  /** How far the top layer sits from solved once the algorithm is done. */
  offset: Turn;
}

/** Undoes a top-layer turn. */
function inverse(turn: Turn): Turn {
  return turn === "U" ? "U'" : turn === "U'" ? "U" : turn;
}

/**
 * A random angle for a case, or null when the set's cases have a fixed angle
 * (F2L slots, the user's own algorithms). Every 2x2 set is a last-layer set.
 */
export function randomAngle(
  setSlug: string | null,
  puzzle: string,
  random: () => number = Math.random,
): CaseAngle | null {
  const turns = puzzle === "2x2x2" || (setSlug !== null && LAST_LAYER_SETS.has(setSlug));
  if (!turns) return null;
  const pick = () => TURNS[Math.min(TURNS.length - 1, Math.floor(random() * TURNS.length))];
  return { auf: pick(), offset: pick() };
}

/**
 * Moves for the cube player that draw the case at `angle`. The player draws
 * the inverse of what it is given, so this is the solve the user performs:
 * the AUF, their algorithm, then the turn that leaves the top layer at the
 * offset.
 */
export function anglePlayerAlg(notation: string, angle: CaseAngle | null): string {
  if (!angle) return notation;
  return [angle.auf, notation, inverse(angle.offset)].filter(Boolean).join(" ");
}

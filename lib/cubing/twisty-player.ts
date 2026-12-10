/**
 * Small helpers shared by every cubing.js `TwistyPlayer` host in the app
 * (scramble previews and the algorithm-trainer visualizer).
 */

/** Minimal shape we touch; the player itself is an untyped custom element. */
interface StylablePlayer {
  style: CSSStyleDeclaration;
}

/**
 * Match pointer behaviour to the view mode.
 *
 * The 3D cube is draggable, so it claims touch input (no page scroll while
 * rotating) and shows a grab cursor. The 2D net is a flat diagram: it lets
 * touches scroll the page and keeps the default cursor.
 */
export function applyTwistyInteractionStyles(
  player: StylablePlayer,
  is2D: boolean,
): void {
  player.style.touchAction = is2D ? "auto" : "none";
  player.style.cursor = is2D ? "default" : "grab";
}

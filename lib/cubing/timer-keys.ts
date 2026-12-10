/**
 * Keyboard rules for the timer, shared by every module's timer.
 *
 * - Space arms the timer (press) and starts it (release).
 * - While solving, any key stops the timer.
 * - Presses with Alt/Ctrl/Meta never arm the timer, so shortcuts such as
 *   Alt+Shift+P (mark +2) cannot start a solve.
 * - Key repeat and typing in inputs are ignored by the caller (see
 *   isTypingTarget).
 */

import type { TimerPhase } from "./timer-machine";

export interface TimerKeyEvent {
  type: "keydown" | "keyup";
  code: string;
  repeat?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
}

export function keyToTimerAction(
  e: TimerKeyEvent,
  phase: TimerPhase,
): "press" | "release" | null {
  if (e.type === "keydown") {
    if (e.repeat) return null;
    if (phase === "running") return "press";
    if (e.code !== "Space") return null;
    if (e.altKey || e.ctrlKey || e.metaKey) return null;
    return "press";
  }
  return e.code === "Space" ? "release" : null;
}

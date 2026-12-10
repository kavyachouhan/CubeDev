/*
 * App-wide "the user is in the middle of something" signal.
 *
 * Features that must not be interrupted (a running timer, inspection, a live
 * challenge round) register themselves by key; non-essential UI such as the
 * feedback prompt checks `isUserBusy()` before appearing and subscribes to
 * hide itself when activity starts. Framework-free so it is unit tested and
 * shared without a React provider.
 */

type Listener = () => void;

const active = new Set<string>();
const listeners = new Set<Listener>();
let lastInteractionAt = 0;

/** A recent key press or pointer action counts as busy for this long. */
export const INTERACTION_GRACE_MS = 8000;

function emit() {
  for (const listener of listeners) listener();
}

/** Mark a source (e.g. "timer") as active or idle. */
export function setActivity(key: string, isActive: boolean) {
  const had = active.has(key);
  if (isActive && !had) active.add(key);
  else if (!isActive && had) active.delete(key);
  else return;
  emit();
}

export function hasActiveActivity(): boolean {
  return active.size > 0;
}

export function markInteraction(now = Date.now()) {
  lastInteractionAt = now;
}

export function subscribeActivity(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** True for an element that is receiving text input. */
export function isTypingTarget(el: Element | null | undefined): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (el as HTMLInputElement).type;
    return !["checkbox", "radio", "button", "submit", "reset", "range", "color", "file"].includes(type);
  }
  return (el as HTMLElement).isContentEditable === true;
}

export interface BusyContext {
  now?: number;
  activeElement?: Element | null;
  /** An overlay (dialog, sheet, menu) is open. */
  overlayOpen?: boolean;
}

/** Whether a non-essential prompt would interrupt the user right now. */
export function isUserBusy(ctx: BusyContext = {}): boolean {
  const now = ctx.now ?? Date.now();
  return (
    hasActiveActivity() ||
    !!ctx.overlayOpen ||
    isTypingTarget(ctx.activeElement) ||
    now - lastInteractionAt < INTERACTION_GRACE_MS
  );
}

/** Test helper: reset module state. */
export function __resetActivityForTests() {
  active.clear();
  listeners.clear();
  lastInteractionAt = 0;
}

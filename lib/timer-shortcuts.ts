/**
 * Pure parts of the timer page's keyboard shortcuts, kept out of the hook so
 * they can be tested. The hook (components/timer/hooks/useKeyboardShortcuts)
 * owns listening and persistence.
 */

import type { EventId } from "./cubing/events";

export type ShortcutAction =
  | "scramble_222"
  | "scramble_333"
  | "scramble_444"
  | "scramble_555"
  | "scramble_666"
  | "scramble_777"
  | "scramble_sq1"
  | "scramble_pyram"
  | "scramble_minx"
  | "scramble_clock"
  | "scramble_skewb"
  | "toggle_manual_timer"
  | "clear_session"
  | "delete_last_solve"
  | "next_session"
  | "prev_session"
  | "next_scramble"
  | "prev_scramble"
  | "mark_dnf"
  | "mark_plus2"
  | "mark_ok";

export interface ShortcutConfig {
  key: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  action: ShortcutAction;
  label: string;
  description: string;
}

/** Event-switch shortcuts, checked against the event registry's ids. */
export const SHORTCUT_EVENTS: Partial<Record<ShortcutAction, EventId>> = {
  scramble_222: "222",
  scramble_333: "333",
  scramble_444: "444",
  scramble_555: "555",
  scramble_666: "666",
  scramble_777: "777",
  scramble_sq1: "sq1",
  scramble_pyram: "pyram",
  scramble_minx: "minx",
  scramble_clock: "clock",
  scramble_skewb: "skewb",
};

/** The shortcut a key event triggers, if any. Ctrl and Cmd are equivalent. */
export function findMatchingShortcut(
  shortcuts: readonly ShortcutConfig[],
  e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">,
): ShortcutConfig | undefined {
  return shortcuts.find(
    (s) =>
      s.key.toLowerCase() === e.key.toLowerCase() &&
      s.ctrl === (e.ctrlKey || e.metaKey) &&
      s.alt === e.altKey &&
      s.shift === e.shiftKey,
  );
}

/**
 * The user's stored shortcuts merged over the defaults: custom bindings are
 * kept, and shortcuts added since they were saved get their default.
 */
export function mergeStoredShortcuts(
  defaults: readonly ShortcutConfig[],
  stored: readonly Partial<ShortcutConfig>[],
): ShortcutConfig[] {
  return defaults.map((shortcut) => {
    const custom = stored.find((s) => s.action === shortcut.action);
    return custom ? { ...shortcut, ...custom } : shortcut;
  });
}

/** Open layers (dialogs, alert dialogs, menus) that own the keyboard. */
export const OPEN_LAYER_SELECTOR =
  '[role="dialog"], [role="alertdialog"], [role="menu"], .modal-open, [data-modal-open="true"]';

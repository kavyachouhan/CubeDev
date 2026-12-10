import { describe, expect, it } from "vitest";
import { DEFAULT_SHORTCUTS } from "@/components/timer/hooks/useKeyboardShortcuts";
import { isEventId } from "@/lib/cubing/events";
import {
  SHORTCUT_EVENTS,
  findMatchingShortcut,
  mergeStoredShortcuts,
} from "@/lib/timer-shortcuts";

const key = (k: string, mods: Partial<Record<"alt" | "shift" | "ctrl" | "meta", boolean>> = {}) => ({
  key: k,
  altKey: !!mods.alt,
  shiftKey: !!mods.shift,
  ctrlKey: !!mods.ctrl,
  metaKey: !!mods.meta,
});

describe("timer keyboard shortcuts", () => {
  it("keeps every default binding unchanged", () => {
    expect(
      DEFAULT_SHORTCUTS.map(
        (s) => `${s.ctrl ? "Ctrl+" : ""}${s.alt ? "Alt+" : ""}${s.shift ? "Shift+" : ""}${s.key}=${s.action}`,
      ),
    ).toEqual([
      "Alt+2=scramble_222",
      "Alt+3=scramble_333",
      "Alt+4=scramble_444",
      "Alt+5=scramble_555",
      "Alt+6=scramble_666",
      "Alt+7=scramble_777",
      "Alt+1=scramble_sq1",
      "Alt+p=scramble_pyram",
      "Alt+m=scramble_minx",
      "Alt+c=scramble_clock",
      "Alt+s=scramble_skewb",
      "Alt+i=toggle_manual_timer",
      "Alt+d=clear_session",
      "Alt+z=delete_last_solve",
      "Alt+ArrowUp=prev_session",
      "Alt+ArrowDown=next_session",
      "Alt+ArrowLeft=prev_scramble",
      "Alt+ArrowRight=next_scramble",
      "Alt+Shift+d=mark_dnf",
      "Alt+Shift+p=mark_plus2",
      "Alt+Shift+o=mark_ok",
    ]);
  });

  it("switches only to events in the registry", () => {
    for (const event of Object.values(SHORTCUT_EVENTS)) {
      expect(isEventId(event!), event).toBe(true);
    }
  });

  it("matches modifiers exactly, treating Cmd as Ctrl", () => {
    expect(findMatchingShortcut(DEFAULT_SHORTCUTS, key("3", { alt: true }))?.action).toBe("scramble_333");
    expect(findMatchingShortcut(DEFAULT_SHORTCUTS, key("P", { alt: true, shift: true }))?.action).toBe("mark_plus2");
    expect(findMatchingShortcut(DEFAULT_SHORTCUTS, key("p", { alt: true }))?.action).toBe("scramble_pyram");
    expect(findMatchingShortcut(DEFAULT_SHORTCUTS, key("3"))).toBeUndefined();
    const custom = [{ ...DEFAULT_SHORTCUTS[0], ctrl: true, alt: false }];
    expect(findMatchingShortcut(custom, key("2", { meta: true }))?.action).toBe("scramble_222");
  });

  it("keeps a user's custom binding and adds new defaults", () => {
    const stored = [{ action: "mark_dnf" as const, key: "x", alt: false, shift: false }];
    const merged = mergeStoredShortcuts(DEFAULT_SHORTCUTS, stored);
    expect(merged).toHaveLength(DEFAULT_SHORTCUTS.length);
    expect(merged.find((s) => s.action === "mark_dnf")).toMatchObject({ key: "x", alt: false });
    expect(merged.find((s) => s.action === "mark_ok")).toEqual(
      DEFAULT_SHORTCUTS.find((s) => s.action === "mark_ok"),
    );
  });
});

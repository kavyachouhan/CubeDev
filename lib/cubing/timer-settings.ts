"use client";

/**
 * Timer settings shared by every module, persisted per browser like the
 * other timer settings. One hold delay applies everywhere.
 */

import { useCallback, useEffect, useState } from "react";
import { clampMbldCubes } from "./events";
import {
  DEFAULT_HOLD_MS,
  DEFAULT_WCA_EVENT_RULES,
  clampHoldMs,
  type WcaEventRulesSetting,
} from "./timer-presets";

export const TIMER_SETTING_KEYS = {
  holdMs: "cubedev-hold-delay-ms",
  wcaEventRules: "cubelab-wca-event-rules",
  competitionWcaRules: "cubelab-competition-wca-event-rules",
  mbldCubes: "cubelab-mbld-cubes",
} as const;

const SETTING_EVENT = "cubedev-timer-setting";

function read<T>(key: string, fallback: T, parse: (raw: unknown) => T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : parse(JSON.parse(raw));
  } catch {
    return fallback;
  }
}

/**
 * A persisted setting. Every instance of the same key stays in sync, so a
 * change in the settings dialog reaches timers mounted elsewhere at once.
 */
function useStoredSetting<T>(key: string, fallback: T, parse: (raw: unknown) => T) {
  const [value, setValue] = useState<T>(() => read(key, fallback, parse));

  useEffect(() => {
    const sync = (e: Event) => {
      if (e instanceof StorageEvent && e.key !== null && e.key !== key) return;
      if (e instanceof CustomEvent && e.detail !== key) return;
      setValue(read(key, fallback, parse));
    };
    window.addEventListener("storage", sync);
    window.addEventListener(SETTING_EVENT, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(SETTING_EVENT, sync);
    };
    // fallback/parse are module constants at each call site
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const update = useCallback(
    (next: T) => {
      setValue(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
        window.dispatchEvent(new CustomEvent(SETTING_EVENT, { detail: key }));
      } catch {}
    },
    [key],
  );

  return [value, update] as const;
}

const parseHold = (raw: unknown) => clampHoldMs(typeof raw === "number" ? raw : undefined);
const parseBool = (fallback: boolean) => (raw: unknown) =>
  typeof raw === "boolean" ? raw : fallback;
const parseRules = (raw: unknown): WcaEventRulesSetting => {
  if (!raw || typeof raw !== "object") return DEFAULT_WCA_EVENT_RULES;
  const r = raw as Partial<WcaEventRulesSetting>;
  return {
    enabled: typeof r.enabled === "boolean" ? r.enabled : false,
    overrides: r.overrides && typeof r.overrides === "object" ? r.overrides : {},
  };
};
const parseCubes = (raw: unknown) => clampMbldCubes(typeof raw === "number" ? raw : 2);
const parseCompetitionRules = parseBool(true);

/** Hold-to-start delay in ms (default 300), used by every timer. */
export function useHoldDelaySetting() {
  return useStoredSetting(TIMER_SETTING_KEYS.holdMs, DEFAULT_HOLD_MS, parseHold);
}

/** Timer: opt-in WCA event rules, globally or per event. */
export function useWcaEventRulesSetting() {
  return useStoredSetting(
    TIMER_SETTING_KEYS.wcaEventRules,
    DEFAULT_WCA_EVENT_RULES,
    parseRules,
  );
}

/** Competitions: WCA event rules switch (default on). */
export function useCompetitionWcaRulesSetting() {
  return useStoredSetting(
    TIMER_SETTING_KEYS.competitionWcaRules,
    true,
    parseCompetitionRules,
  );
}

/** Multi-Blind cube count for the scramble counter. */
export function useMbldCubesSetting() {
  return useStoredSetting(TIMER_SETTING_KEYS.mbldCubes, 2, parseCubes);
}

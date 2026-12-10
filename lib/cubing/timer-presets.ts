/**
 * Module-specific timer rules. Every module uses the same engine
 * (timer-machine.ts); this file is the whole surface where they differ.
 *
 * - Timer: 15s inspection for every event when inspection is on, with
 *   automatic +2/DNF. "WCA event rules" (no inspection for blindfolded
 *   events, Multi-Blind time limit) are opt-in, globally or per event.
 * - Competitions: inspection always on; WCA event rules on by default, but
 *   the user can switch them off.
 * - Challenge Rooms: inspection always on and WCA event rules always on, so
 *   every participant in a room plays by the same rules.
 * - Algorithm Trainer: no penalties; a 15s countdown that starts the solve.
 */

import { clampMbldCubes, getEventOrDefault, type EventId } from "./events";
import { INSPECTION_LIMIT_MS, mbldTimeLimitMs } from "./penalty";
import { WCA_INSPECTION, type TimerConfig } from "./timer-machine";

export type TimerModule = "timer" | "competition" | "room" | "trainer";

export const DEFAULT_HOLD_MS = 300;
export const MAX_HOLD_MS = 1000;

export interface WcaEventRulesSetting {
  /** Apply WCA event rules to every event... */
  enabled: boolean;
  /** ...except where an event overrides it. */
  overrides: Partial<Record<EventId, boolean>>;
}

export const DEFAULT_WCA_EVENT_RULES: WcaEventRulesSetting = {
  enabled: false,
  overrides: {},
};

export interface TimerUserSettings {
  holdMs?: number;
  /** Timer/Trainer inspection toggle (default on). */
  inspectionEnabled?: boolean;
  /** Timer: WCA event rules setting. */
  wcaEventRules?: WcaEventRulesSetting;
  /** Competitions: WCA event rules switch (default on). */
  competitionWcaRules?: boolean;
  /** Multi-Blind cube count, for the time limit. */
  mbldCubes?: number;
}

/** Whether event-specific WCA rules apply to this module and event. */
export function wcaEventRulesActive(
  module: TimerModule,
  eventId: string,
  settings: TimerUserSettings = {},
): boolean {
  switch (module) {
    case "room":
      return true;
    case "competition":
      return settings.competitionWcaRules ?? true;
    case "trainer":
      return false;
    case "timer": {
      const rules = settings.wcaEventRules ?? DEFAULT_WCA_EVENT_RULES;
      const id = getEventOrDefault(eventId).id;
      return rules.overrides[id] ?? rules.enabled;
    }
  }
}

export function clampHoldMs(ms: number | undefined): number {
  if (ms === undefined || !Number.isFinite(ms)) return DEFAULT_HOLD_MS;
  return Math.min(MAX_HOLD_MS, Math.max(0, Math.round(ms)));
}

export function resolveTimerConfig(
  module: TimerModule,
  eventId: string,
  settings: TimerUserSettings = {},
): TimerConfig {
  const event = getEventOrDefault(eventId);
  const holdMs = clampHoldMs(settings.holdMs);

  if (module === "trainer") {
    return {
      holdMs,
      inspection:
        settings.inspectionEnabled === false
          ? null
          : { policy: "autostart", limitMs: INSPECTION_LIMIT_MS },
    };
  }

  const rulesActive = wcaEventRulesActive(module, eventId, settings);
  const userInspection =
    module === "timer" ? settings.inspectionEnabled ?? true : true;
  const inspection =
    userInspection && !(rulesActive && !event.wcaRules.inspection)
      ? WCA_INSPECTION
      : null;

  const config: TimerConfig = { holdMs, inspection };
  if (rulesActive && event.wcaRules.timeLimit === "mbld") {
    config.timeLimit = {
      ms: mbldTimeLimitMs(clampMbldCubes(settings.mbldCubes ?? 2)),
    };
  }
  return config;
}

/** Status line under the timer readout, shared by every module. */
export function timerStatusText(
  phase: "idle" | "holding" | "ready" | "inspection" | "running" | "stopped",
  options: { inspection: boolean; inspecting: boolean },
): string {
  switch (phase) {
    case "idle":
      return options.inspection
        ? "Hold SPACE or touch and hold, then release to start inspection"
        : "Hold SPACE or touch and hold timer, then release to start";
    case "holding":
      return options.inspection && !options.inspecting
        ? "Release to start inspection"
        : "Keep holding…";
    case "ready":
      return "Release to start";
    case "inspection":
      return "Inspecting… hold SPACE or touch to get ready";
    case "running":
      return "Solving... (any key or touch to stop)";
    case "stopped":
      return "Great solve! (SPACE or touch for next)";
  }
}

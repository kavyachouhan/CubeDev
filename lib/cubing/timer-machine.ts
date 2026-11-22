/**
 * The shared timer engine: one state machine for the Timer, Competitions,
 * Challenge Rooms, the Algorithm Trainer and the landing-page timer.
 *
 * It is a pure reducer. Every action carries its own timestamp, so the
 * engine is deterministic and unit-testable; the React hook in
 * use-cube-timer.ts feeds it real input and animation-frame ticks.
 *
 * Module differences (inspection rules, penalties, time limits, hold delay)
 * come in through TimerConfig, built by resolveTimerConfig in
 * timer-presets.ts. Nothing module-specific lives here.
 */

import {
  INSPECTION_DNF_MS,
  INSPECTION_LIMIT_MS,
  inspectionPenalty,
  type Penalty,
} from "./penalty";

export type TimerPhase =
  | "idle"
  /** Pressed; waiting for the hold delay (or, before inspection, for release). */
  | "holding"
  /** Held long enough: releasing starts the solve. */
  | "ready"
  | "inspection"
  | "running"
  | "stopped";

export interface TimerConfig {
  /** How long the press must be held before the solve can start. */
  holdMs: number;
  /**
   * null: no inspection, the press arms the solve directly.
   * "wca": +2 for starting at 15s or later, DNF at 17s (A4d1/A4d2).
   * "autostart": a plain countdown that starts the solve at the limit, with
   * no penalties (Algorithm Trainer).
   */
  inspection: null | { policy: "wca" | "autostart"; limitMs: number };
  /**
   * Optional attempt time limit. Reaching it stops the attempt and scores it
   * with the limit as its time (Multi-Blind, H1b1).
   */
  timeLimit?: { ms: number };
}

export interface AttemptResult {
  /** Time on the timer in ms (0 when inspection ended the attempt). */
  rawMs: number;
  inspectionPenalty: Penalty;
  /** How long inspection lasted, or null without inspection. */
  inspectionElapsedMs: number | null;
  endedBy: "stop" | "inspection-dnf" | "time-limit";
}

export interface TimerState {
  phase: TimerPhase;
  /** When the current press began (holding/ready). */
  pressAt: number | null;
  /** When inspection began; stays set through holding/ready during it. */
  inspectionStartAt: number | null;
  /** When the solve began. */
  startAt: number | null;
  /** Penalty fixed when the solve started (or the live one during inspection). */
  inspectionPenalty: Penalty;
  /** Set once, when the attempt ends. */
  result: AttemptResult | null;
}

export type TimerAction =
  | { type: "PRESS"; at: number }
  | { type: "RELEASE"; at: number }
  | { type: "TICK"; at: number }
  | { type: "RESET" };

export const INITIAL_TIMER_STATE: TimerState = {
  phase: "idle",
  pressAt: null,
  inspectionStartAt: null,
  startAt: null,
  inspectionPenalty: "none",
  result: null,
};

/** Standard inspection for a config: 15s, WCA penalties. */
export const WCA_INSPECTION: TimerConfig["inspection"] = {
  policy: "wca",
  limitMs: INSPECTION_LIMIT_MS,
};

function stop(state: TimerState, result: AttemptResult): TimerState {
  return { ...state, phase: "stopped", pressAt: null, result };
}

function inspectionElapsed(state: TimerState, at: number): number | null {
  return state.inspectionStartAt === null ? null : at - state.inspectionStartAt;
}

function penaltyAt(state: TimerState, at: number, config: TimerConfig): Penalty {
  const elapsed = inspectionElapsed(state, at);
  if (elapsed === null || config.inspection?.policy !== "wca") return "none";
  return inspectionPenalty(elapsed);
}

function startSolve(state: TimerState, at: number, config: TimerConfig): TimerState {
  return {
    ...state,
    phase: "running",
    pressAt: null,
    startAt: at,
    inspectionPenalty: penaltyAt(state, at, config),
  };
}

/** Whether the press arms the solve (vs. starting inspection on release). */
function pressArmsSolve(state: TimerState, config: TimerConfig): boolean {
  return config.inspection === null || state.inspectionStartAt !== null;
}

/** Applies inspection overrun and time limit rules at time `at`. */
function applyTime(state: TimerState, at: number, config: TimerConfig): TimerState {
  const elapsed = inspectionElapsed(state, at);
  const inInspection =
    elapsed !== null && state.startAt === null && state.phase !== "stopped";

  if (inInspection && config.inspection) {
    if (config.inspection.policy === "wca") {
      if (elapsed >= INSPECTION_DNF_MS) {
        return stop(state, {
          rawMs: 0,
          inspectionPenalty: "DNF",
          inspectionElapsedMs: elapsed,
          endedBy: "inspection-dnf",
        });
      }
      const live = inspectionPenalty(elapsed);
      if (live !== state.inspectionPenalty) {
        state = { ...state, inspectionPenalty: live };
      }
    } else if (elapsed >= config.inspection.limitMs) {
      // autostart: the solve begins exactly when the countdown ends
      return startSolve(
        state,
        state.inspectionStartAt! + config.inspection.limitMs,
        config,
      );
    }
  }

  if (state.phase === "running" && config.timeLimit && state.startAt !== null) {
    const { ms } = config.timeLimit;
    if (at - state.startAt >= ms) {
      return stop(state, {
        rawMs: ms,
        inspectionPenalty: state.inspectionPenalty,
        inspectionElapsedMs: state.startAt - (state.inspectionStartAt ?? state.startAt),
        endedBy: "time-limit",
      });
    }
  }

  // The hold delay elapsing turns a held press into "ready".
  if (
    state.phase === "holding" &&
    state.pressAt !== null &&
    pressArmsSolve(state, config) &&
    at - state.pressAt >= config.holdMs
  ) {
    return { ...state, phase: "ready" };
  }

  return state;
}

export function timerReducer(
  state: TimerState,
  action: TimerAction,
  config: TimerConfig,
): TimerState {
  if (action.type === "RESET") return INITIAL_TIMER_STATE;

  const at = action.at;
  const timed = applyTime(state, at, config);
  // An inspection DNF or time limit ended the attempt before this action.
  if (timed.phase === "stopped" && state.phase !== "stopped") return timed;
  // Autostart can begin the solve during a tick or a press.
  if (timed.phase === "running" && state.phase !== "running") {
    return action.type === "TICK" ? timed : timerReducer(timed, action, config);
  }

  switch (action.type) {
    case "TICK":
      return timed;

    case "PRESS": {
      const s = timed;
      if (s.phase === "running") {
        const end = at - s.startAt!;
        return stop(s, {
          rawMs: config.timeLimit ? Math.min(end, config.timeLimit.ms) : end,
          inspectionPenalty: s.inspectionPenalty,
          inspectionElapsedMs:
            s.inspectionStartAt === null ? null : s.startAt! - s.inspectionStartAt,
          endedBy: "stop",
        });
      }
      if (s.phase === "idle" || s.phase === "stopped") {
        const fresh: TimerState = { ...INITIAL_TIMER_STATE, pressAt: at, phase: "holding" };
        if (config.inspection === null && config.holdMs <= 0) {
          return { ...fresh, phase: "ready" };
        }
        return fresh;
      }
      if (s.phase === "inspection") {
        return {
          ...s,
          pressAt: at,
          phase: config.holdMs <= 0 ? "ready" : "holding",
        };
      }
      return s;
    }

    case "RELEASE": {
      const s = timed;
      if (s.phase === "ready") return startSolve(s, at, config);
      if (s.phase === "holding") {
        if (!pressArmsSolve(s, config)) {
          // First release starts inspection.
          return {
            ...s,
            phase: "inspection",
            pressAt: null,
            inspectionStartAt: at,
            inspectionPenalty: "none",
          };
        }
        // Released before the hold delay: back to where the press came from.
        return {
          ...s,
          pressAt: null,
          phase: s.inspectionStartAt !== null ? "inspection" : "idle",
        };
      }
      return s;
    }
  }
}

// ---------------------------------------------------------------------------
// Read helpers for UIs
// ---------------------------------------------------------------------------

/** Holding, ready, inspecting or solving: input belongs to the timer. */
export function isTimerActive(state: TimerState): boolean {
  return (
    state.phase === "holding" ||
    state.phase === "ready" ||
    state.phase === "inspection" ||
    state.phase === "running"
  );
}

/** Inspection is counting (including while holding to start). */
export function isInspecting(state: TimerState): boolean {
  return state.inspectionStartAt !== null && state.startAt === null && state.phase !== "stopped";
}

/** Elapsed solve time for display. */
export function elapsedMs(state: TimerState, now: number): number {
  if (state.result) return state.result.rawMs;
  if (state.startAt !== null) return Math.max(0, now - state.startAt);
  return 0;
}

/** Inspection time left in ms; negative once overrun. */
export function inspectionRemainingMs(
  state: TimerState,
  now: number,
  config: TimerConfig,
): number {
  const limit = config.inspection?.limitMs ?? INSPECTION_LIMIT_MS;
  if (state.inspectionStartAt === null) return limit;
  return limit - (now - state.inspectionStartAt);
}

/**
 * What the readout should show during inspection: whole seconds left, then
 * "+2" while starting would cost two seconds, then "DNF".
 */
export function inspectionDisplay(
  state: TimerState,
  now: number,
  config: TimerConfig,
): string {
  const remaining = inspectionRemainingMs(state, now, config);
  if (remaining > 0) return String(Math.ceil(remaining / 1000));
  if (config.inspection?.policy !== "wca") return "0";
  return penaltyAt(state, now, config) === "DNF" ? "DNF" : "+2";
}

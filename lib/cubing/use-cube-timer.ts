"use client";

/**
 * The one React hook every timer uses. It feeds the shared engine
 * (timer-machine.ts) with keyboard, touch/mouse and animation-frame ticks,
 * plays the standard sounds and reports start/stop.
 *
 * Keyboard listeners sit on `window` in the bubble phase on purpose: open
 * modals, menus and lightboxes stop key events at the React root
 * (components/ui/overlay.ts `isolateKeys`), which keeps the timer quiet
 * while they are open.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { isTypingTarget } from "@/lib/dom/is-typing-target";
import { playAlert, playBeep, unlockTimerAudio } from "./timer-audio";
import { keyToTimerAction } from "./timer-keys";
import {
  INITIAL_TIMER_STATE,
  elapsedMs,
  inspectionDisplay,
  inspectionRemainingMs,
  isInspecting,
  isTimerActive,
  timerReducer,
  type AttemptResult,
  type TimerAction,
  type TimerConfig,
  type TimerState,
} from "./timer-machine";

/** Inspection calls at 8s and 12s elapsed (Regulations A3b3/A3b4). */
const INSPECTION_CALLS_MS = [8_000, 12_000];

export interface UseCubeTimerOptions {
  config: TimerConfig;
  /** Accept input at all (default true). */
  enabled?: boolean;
  /** Listen to Space/any-key on window (default true). */
  keyboard?: boolean;
  /** Extra condition that suspends keyboard input, e.g. a settings dialog. */
  blockKeys?: () => boolean;
  /** Play start/stop beeps and inspection calls (default true). */
  sounds?: boolean;
  onStart?: (at: number) => void;
  onStop?: (result: AttemptResult) => void;
  /**
   * Called for a press while solving, before the timer stops. Return "split"
   * to keep the timer running (phase splits), or "stop".
   */
  onRunningPress?: () => "split" | "stop";
}

export function useCubeTimer(options: UseCubeTimerOptions) {
  const {
    config,
    enabled = true,
    keyboard = true,
    sounds = true,
  } = options;

  const [state, setState] = useState<TimerState>(INITIAL_TIMER_STATE);
  const [now, setNow] = useState(0);

  const stateRef = useRef(state);
  const configRef = useRef(config);
  const optionsRef = useRef(options);
  const keyHeldRef = useRef(false);
  const pointerHeldRef = useRef(false);
  const prevTickRef = useRef(0);

  useEffect(() => {
    configRef.current = config;
  }, [config]);
  useEffect(() => {
    optionsRef.current = options;
  });

  const dispatch = useCallback(
    (action: TimerAction) => {
      const prev = stateRef.current;
      const next = timerReducer(prev, action, configRef.current);
      if (next === prev) return;
      stateRef.current = next;
      setState(next);
      if ("at" in action) setNow(action.at);

      const opts = optionsRef.current;
      const playSounds = opts.sounds ?? true;

      if (next.phase === "running" && prev.phase !== "running") {
        if (playSounds) playBeep();
        opts.onStart?.(next.startAt!);
      }
      if (next.result && next.result !== prev.result) {
        if (playSounds) playBeep();
        opts.onStop?.(next.result);
      }
      // Inspection calls when 8s and 12s have elapsed.
      if (
        playSounds &&
        action.type === "TICK" &&
        next.inspectionStartAt !== null &&
        next.startAt === null &&
        prev.inspectionStartAt === next.inspectionStartAt
      ) {
        const before = prevTickRef.current - next.inspectionStartAt;
        const after = action.at - next.inspectionStartAt;
        if (INSPECTION_CALLS_MS.some((call) => before < call && after >= call)) {
          playAlert();
        }
      }
      if (action.type === "TICK") prevTickRef.current = action.at;
    },
    [],
  );

  const press = useCallback(() => {
    if (!(optionsRef.current.enabled ?? true)) return;
    unlockTimerAudio();
    const current = stateRef.current;
    if (current.phase === "running" && optionsRef.current.onRunningPress) {
      if (optionsRef.current.onRunningPress() === "split") return;
    }
    dispatch({ type: "PRESS", at: performance.now() });
  }, [dispatch]);

  const release = useCallback(() => {
    dispatch({ type: "RELEASE", at: performance.now() });
  }, [dispatch]);

  const reset = useCallback(() => {
    keyHeldRef.current = false;
    pointerHeldRef.current = false;
    stateRef.current = INITIAL_TIMER_STATE;
    setState(INITIAL_TIMER_STATE);
  }, []);

  // Animation-frame clock while anything time-dependent is happening.
  const ticking =
    state.phase === "holding" ||
    state.phase === "ready" ||
    state.phase === "inspection" ||
    state.phase === "running";
  useEffect(() => {
    if (!ticking) return;
    prevTickRef.current = performance.now();
    let frame = 0;
    const tick = () => {
      const at = performance.now();
      dispatch({ type: "TICK", at });
      setNow(at);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [ticking, dispatch]);

  // Keyboard
  useEffect(() => {
    if (!keyboard || !enabled) return;

    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e)) return;
      if (optionsRef.current.blockKeys?.()) return;
      const action = keyToTimerAction(
        {
          type: e.type as "keydown" | "keyup",
          code: e.code,
          repeat: e.repeat,
          altKey: e.altKey,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
        },
        stateRef.current.phase,
      );
      if (e.code === "Space") e.preventDefault();
      if (action === "press") {
        if (e.code !== "Space") e.preventDefault();
        if (e.code === "Space") keyHeldRef.current = true;
        press();
      } else if (action === "release") {
        // Ignore a keyup whose keydown never reached us (e.g. swallowed by
        // another component), so it cannot start a solve on its own.
        if (!keyHeldRef.current) return;
        keyHeldRef.current = false;
        release();
      }
    };

    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    };
  }, [keyboard, enabled, press, release]);

  // Touch and mouse: spread onto the timer surface.
  const onPointerStart = useCallback(
    (e: React.TouchEvent | React.MouseEvent) => {
      if (!(optionsRef.current.enabled ?? true)) return;
      e.preventDefault();
      if (pointerHeldRef.current) return;
      pointerHeldRef.current = true;
      press();
    },
    [press],
  );
  const onPointerEnd = useCallback(
    (e: React.TouchEvent | React.MouseEvent) => {
      if (!(optionsRef.current.enabled ?? true)) return;
      e.preventDefault();
      if (!pointerHeldRef.current) return;
      pointerHeldRef.current = false;
      release();
    },
    [release],
  );

  const inspecting = isInspecting(state);
  const clock = now;
  // How far a held press is towards "ready" (0..1), for progress bars
  const armsSolve = config.inspection === null || state.inspectionStartAt !== null;
  const holdProgress =
    state.phase === "ready"
      ? 1
      : state.phase === "holding" && state.pressAt !== null && armsSolve
        ? config.holdMs <= 0
          ? 1
          : Math.min(1, Math.max(0, (clock - state.pressAt) / config.holdMs))
        : 0;

  return {
    state,
    phase: state.phase,
    config,
    /** Holding, ready, inspecting or solving. */
    isActive: isTimerActive(state),
    /** Inspection is counting (also while holding to start the solve). */
    inspecting,
    /** Solve time to show. */
    displayMs: elapsedMs(state, clock),
    /** Inspection readout: seconds left, then "+2", then "DNF". */
    inspectionText: inspectionDisplay(state, clock, config),
    inspectionRemainingMs: inspectionRemainingMs(state, clock, config),
    /** Progress of a held press towards "ready", 0..1. */
    holdProgress,
    /** Live inspection penalty while inspecting, then the one applied. */
    inspectionPenalty: state.inspectionPenalty,
    result: state.result,
    sounds,
    press,
    release,
    reset,
    pointerHandlers: {
      onTouchStart: onPointerStart,
      onTouchEnd: onPointerEnd,
      onMouseDown: onPointerStart,
      onMouseUp: onPointerEnd,
    },
  };
}

export type CubeTimer = ReturnType<typeof useCubeTimer>;

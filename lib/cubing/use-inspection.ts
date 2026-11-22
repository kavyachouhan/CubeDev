"use client";

/**
 * A standalone WCA inspection countdown for timers whose solve is timed
 * elsewhere: manual entry (the solve is typed in afterwards) and Stackmat
 * (the hardware times the solve). It applies the same rules as the shared
 * timer engine: +2 when the solve starts at 15s or later, DNF at 17s
 * (Regulations A4d1/A4d2), with calls at 8s and 12s.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  INSPECTION_DNF_MS,
  INSPECTION_LIMIT_MS,
  inspectionPenalty,
  type Penalty,
} from "./penalty";
import { playAlert, playBeep } from "./timer-audio";

const CALLS_MS = [8_000, 12_000];

export function useInspection(options: {
  /** Inspection reached 17s: the attempt is a DNF. */
  onOverrun?: () => void;
  sounds?: boolean;
} = {}) {
  const [startAt, setStartAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const lastTickRef = useRef(0);

  const isInspecting = startAt !== null;

  useEffect(() => {
    if (startAt === null) return;
    let frame = 0;
    lastTickRef.current = startAt;
    const tick = () => {
      const at = performance.now();
      const before = lastTickRef.current - startAt;
      const elapsed = at - startAt;
      lastTickRef.current = at;
      if ((optionsRef.current.sounds ?? true) && CALLS_MS.some((c) => before < c && elapsed >= c)) {
        playAlert();
      }
      if (elapsed >= INSPECTION_DNF_MS) {
        setStartAt(null);
        optionsRef.current.onOverrun?.();
        return;
      }
      setNow(at);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [startAt]);

  const start = useCallback(() => {
    const at = performance.now();
    setNow(at);
    setStartAt(at);
    if (optionsRef.current.sounds ?? true) playBeep();
  }, []);

  /** Ends inspection as the solve starts; returns the inspection penalty. */
  const stop = useCallback((): Penalty => {
    if (startAt === null) return "none";
    setStartAt(null);
    return inspectionPenalty(performance.now() - startAt);
  }, [startAt]);

  /** Abandons inspection without a result. */
  const cancel = useCallback(() => setStartAt(null), []);

  const elapsed = startAt === null ? 0 : now - startAt;
  const remainingMs = INSPECTION_LIMIT_MS - elapsed;
  const livePenalty = startAt === null ? "none" : inspectionPenalty(elapsed);

  return {
    isInspecting,
    remainingMs,
    /** Seconds left, then "+2", then "DNF" — same as the main timer. */
    text:
      remainingMs > 0
        ? String(Math.ceil(remainingMs / 1000))
        : livePenalty === "DNF"
          ? "DNF"
          : "+2",
    livePenalty,
    start,
    stop,
    cancel,
  };
}

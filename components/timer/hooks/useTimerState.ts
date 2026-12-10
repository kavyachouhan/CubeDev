import { useState, useCallback, useEffect } from "react";
import { TimerRecord } from "../../../lib/stats-utils";
import { normalizeEventId } from "@/lib/cubing/events";
import { useEventScramble } from "@/lib/cubing/use-event-scramble";
import { useMbldCubesSetting } from "@/lib/cubing/timer-settings";

// Persistent event id; legacy ids (e.g. "444bld") are normalized on read
function usePersistentEventId(key: string, defaultValue: string) {
  const [state, setState] = useState<string>(() => {
    if (typeof window === "undefined") return defaultValue;
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? defaultValue : normalizeEventId(raw);
    } catch {
      return defaultValue;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, state);
    } catch {}
  }, [key, state]);
  return [state, setState] as const;
}

export const useTimerState = () => {
  // Timer state
  const [history, setHistory] = useState<TimerRecord[]>([]);
  const [selectedEvent, setSelectedEvent] = usePersistentEventId(
    "cubelab-selected-event",
    "333"
  );
  const [mbldCubes, setMbldCubes] = useMbldCubesSetting();
  const [lastSolveId, setLastSolveId] = useState<string | null>(null);
  const [isTimerFocusMode, setIsTimerFocusMode] = useState(false);

  // The scramble belongs to the selected event: switching event clears it at
  // once, and a late result for the previous event is discarded.
  const scrambleState = useEventScramble(selectedEvent, { cubes: mbldCubes });
  const currentScramble = scrambleState.scramble ?? "";
  const handleNewScramble = scrambleState.regenerate;

  const handleEventChange = useCallback(
    (newEvent: string) => {
      setSelectedEvent(normalizeEventId(newEvent));
    },
    [setSelectedEvent]
  );

  // Add solve to history
  const addSolve = useCallback((solve: TimerRecord) => {
    setHistory((prev) => [...prev, solve]);
    setLastSolveId(solve.id);
  }, []);

  // Update solve in history
  const updateSolve = useCallback(
    (solveId: string, updates: Partial<TimerRecord>) => {
      setHistory((prev) =>
        prev.map((solve) =>
          solve.id === solveId ? { ...solve, ...updates } : solve
        )
      );
    },
    []
  );

  // Remove solve from history
  const removeSolve = useCallback(
    (solveId: string) => {
      setHistory((prev) => prev.filter((solve) => solve.id !== solveId));
      if (lastSolveId === solveId) {
        setLastSolveId(null);
      }
    },
    [lastSolveId]
  );

  // Clear all solves in a session
  const clearSessionHistory = useCallback((sessionId: string) => {
    setHistory((prev) => prev.filter((solve) => solve.sessionId !== sessionId));
    setLastSolveId(null);
  }, []);

  // Replace entire history (e.g., on import)
  const setCompleteHistory = useCallback((newHistory: TimerRecord[]) => {
    setHistory(newHistory);
  }, []); // no dependencies

  // Filter history by session
  const getSessionHistory = useCallback(
    (sessionId: string) => {
      return history.filter((solve) => solve.sessionId === sessionId);
    },
    [history]
  );

  // Filter history by event
  const getEventHistory = useCallback(
    (sessionId: string, event: string) => {
      return history.filter(
        (solve) => solve.sessionId === sessionId && solve.event === event
      );
    },
    [history]
  );

  // Toggle timer focus mode
  const setTimerFocusMode = useCallback((isActive: boolean) => {
    setIsTimerFocusMode(isActive);
  }, []);

  return {
    // State
    history,
    selectedEvent,
    currentScramble,
    scrambleError: scrambleState.error,
    isMultiScramble: scrambleState.isMulti,
    mbldCubes,
    lastSolveId,
    isTimerFocusMode,

    // Actions
    handleNewScramble,
    setMbldCubes,
    handleEventChange,
    addSolve,
    updateSolve,
    removeSolve,
    clearSessionHistory,
    setCompleteHistory,
    setTimerFocusMode,

    // Computed values
    getSessionHistory,
    getEventHistory,

    // Setters
    setSelectedEvent,
    setLastSolveId,
  };
};
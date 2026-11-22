"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Settings } from "lucide-react";
import { cx } from "@/lib/cx";
import {
  makeCardPanelShell,
  type PanelShellComponent,
} from "./TimerShell";
import { IconButton } from "@/components/ui/IconButton";
import { Spinner } from "@/components/ui/Spinner";
import {
  getSplitMethod,
  ConsistencyCoachSettings,
  DEFAULT_CONSISTENCY_SETTINGS,
  BPM_TO_MS,
  type PhaseSplit,
} from "@/lib/phase-splits";
import PhaseResults from "./PhaseResults";
import TimerSettingsModal from "./TimerSettingsModal";
import { TimerMode } from "./TimerSettings";
import PhaseIndicator from "./PhaseIndicator";
import PenaltyButtons from "./PenaltyButtons";
import TimerCore from "./TimerCore";
import ManualTimerCore from "./ManualTimerCore";
import StackmatTimerCore from "./StackmatTimerCore";
import ConfettiCelebration from "./ConfettiCelebration";
import MbldResultForm from "./MbldResultForm";
import {
  ExtendedStatsVisibility,
  DEFAULT_EXTENDED_STATS,
} from "./StatsVisibilitySettings";
import type { TimerRecord } from "@/lib/stats-utils";
import { isMultiScrambleEvent } from "@/lib/cubing/events";
import {
  formatResult,
  markPenalty,
  resolveResult,
  type AttemptFacts,
  type Penalty,
  type PenaltyCommand,
} from "@/lib/cubing/penalty";
import { detectPersonalBest, type PersonalBestType } from "@/lib/cubing/personal-best";
import { playAlert, playTone } from "@/lib/cubing/timer-audio";
import { resolveTimerConfig, timerStatusText } from "@/lib/cubing/timer-presets";
import {
  useHoldDelaySetting,
  useWcaEventRulesSetting,
} from "@/lib/cubing/timer-settings";
import { useCubeTimer } from "@/lib/cubing/use-cube-timer";
import type {
  RegisteredShortcut,
  SolveInput,
} from "./hooks/useTimerPageController";

// Persistent boolean that reads/writes localStorage on first render
function usePersistentBool(key: string, defaultValue: boolean) {
  const [state, setState] = useState<boolean>(() => {
    if (typeof window === "undefined") return defaultValue;
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? defaultValue : JSON.parse(raw);
    } catch {
      return defaultValue;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch {}
  }, [key, state]);
  return [state, setState] as const;
}

const TimerCardShell = makeCardPanelShell("Timer", "cubelab-timer-expanded");

interface TimerDisplayProps {
  /** Selected event: decides WCA event rules and Multi-Blind entry. */
  event: string;
  /** Multi-Blind cubes attempted (the scramble counter). */
  mbldCubes?: number;
  /** Saves a finished attempt; resolves to the new solve's id. */
  onRecordSolve: (input: SolveInput) => Promise<string | null> | void;
  /** Changes the last solve's penalty. */
  onApplyPenalty?: (command: PenaltyCommand) => void;
  lastSolveId?: string | null;
  /** Focus mode: true while inspecting or solving, if focus mode is on. */
  onTimerStateChange?: (isActive: boolean) => void;
  /** True whenever the timer owns the keyboard (holding, inspecting, solving). */
  onTimerActiveChange?: (isActive: boolean) => void;
  /** Lets page-level keyboard shortcuts reach timer-owned actions. */
  registerShortcutHandler?: (
    shortcut: RegisteredShortcut,
    handler: (() => void) | null,
  ) => void;
  history?: TimerRecord[];
  extendedStatsVisibility?: ExtendedStatsVisibility;
  onToggleExtendedStat?: (stat: keyof ExtendedStatsVisibility) => void;
  /** Chrome the timer renders inside. Defaults to the collapsible card. */
  shell?: PanelShellComponent;
  /** Sizing for the timer readout; the compact layout fills its grid row. */
  coreClassName?: string;
  /** Hides the "hold to start" helper line. */
  hideStatusText?: boolean;
  /** Sizing for the wrapper around the active timer mode. */
  contentClassName?: string;
  /** Shrinks in-timer controls where vertical space is scarce. */
  dense?: boolean;
}

/** A Multi-Blind attempt waiting for its solved count. */
interface PendingMbld {
  rawMs: number;
  penalty: Penalty;
  inspectionPenalty: Penalty;
  timerMode: TimerMode;
  /**
   * Cubes attempted, fixed when the timer stopped: changing the counter
   * afterwards sets up the next attempt, not this one.
   */
  attempted?: number;
}

export default function TimerDisplay({
  event,
  mbldCubes = 2,
  onRecordSolve,
  onApplyPenalty,
  lastSolveId,
  onTimerStateChange,
  onTimerActiveChange,
  registerShortcutHandler,
  history = [],
  extendedStatsVisibility,
  onToggleExtendedStat,
  shell,
  coreClassName,
  hideStatusText,
  contentClassName,
  dense,
}: TimerDisplayProps) {
  const [showPenaltyButtons, setShowPenaltyButtons] = useState(false);
  const [isSavingSolve, setIsSavingSolve] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  /** The last attempt's facts, for the penalty buttons and readout. */
  const [lastAttempt, setLastAttempt] = useState<AttemptFacts | null>(null);
  const [pendingMbld, setPendingMbld] = useState<PendingMbld | null>(null);
  const [timerMode, setTimerMode] = useState<TimerMode>(() => {
    if (typeof window === "undefined") return "normal";
    try {
      const saved = localStorage.getItem("cubelab-timer-mode");
      return (saved as TimerMode) || "normal";
    } catch {
      return "normal";
    }
  });
  const [inspectionEnabled, setInspectionEnabled] = usePersistentBool(
    "cubelab-inspection-enabled",
    true
  );
  const [focusModeEnabled, setFocusModeEnabled] = usePersistentBool(
    "cubelab-focus-mode-enabled",
    false
  );
  const [mutePbSound, setMutePbSound] = usePersistentBool(
    "cubelab-mute-pb-sound",
    false
  );
  const [holdMs] = useHoldDelaySetting();
  const [wcaEventRules] = useWcaEventRulesSetting();

  // Achievement/Celebration state
  const [showCelebration, setShowCelebration] = useState(false);
  const [celebrationType, setCelebrationType] =
    useState<PersonalBestType>("single");
  const [celebrationTime, setCelebrationTime] = useState<string>("");

  // Phase Split Settings
  const [phaseSplitsEnabled, setPhaseSplitsEnabled] = usePersistentBool(
    "cubelab-phase-splits-enabled",
    false
  );
  const [selectedSplitMethod, setSelectedSplitMethod] = useState<string>(() => {
    if (typeof window === "undefined") return "cfop";
    try {
      const saved = localStorage.getItem("cubelab-split-method");
      return saved || "cfop";
    } catch {
      return "cfop";
    }
  });
  const [currentSplits, setCurrentSplits] = useState<PhaseSplit[]>([]);
  const [currentPhaseIndex, setCurrentPhaseIndex] = useState<number>(0); // Track which phase we're on
  // Refs mirror the split state so input handlers never read a stale value
  const splitsRef = useRef<PhaseSplit[]>([]);
  const solveStartRef = useRef(0);

  // Consistency Coach Settings
  const [consistencyCoach, setConsistencyCoach] =
    useState<ConsistencyCoachSettings>(() => {
      if (typeof window === "undefined") return DEFAULT_CONSISTENCY_SETTINGS;
      try {
        const saved = localStorage.getItem("cubelab-consistency-coach");
        return saved ? JSON.parse(saved) : DEFAULT_CONSISTENCY_SETTINGS;
      } catch {
        return DEFAULT_CONSISTENCY_SETTINGS;
      }
    });
  const metronomeRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const timerContentRef = useRef<HTMLDivElement>(null);
  const showSettingsRef = useRef(showSettings);
  const celebratedSolveIdRef = useRef<string | null>(null); // Track last celebrated solve ID

  const isMulti = isMultiScrambleEvent(event);

  useEffect(() => {
    showSettingsRef.current = showSettings;
  }, [showSettings]);

  // Persist split method
  useEffect(() => {
    try {
      localStorage.setItem("cubelab-split-method", selectedSplitMethod);
    } catch {}
  }, [selectedSplitMethod]);

  // Persist timer mode
  useEffect(() => {
    try {
      localStorage.setItem("cubelab-timer-mode", timerMode);
    } catch {}
  }, [timerMode]);

  // Disable incompatible settings when timer mode changes
  useEffect(() => {
    // Phase splits are only available in Normal timer mode
    if (timerMode !== "normal" && phaseSplitsEnabled) {
      setPhaseSplitsEnabled(false);
    }

    // Consistency coach is not available in Manual timer mode
    if (timerMode === "manual" && consistencyCoach.enabled) {
      setConsistencyCoach((prev) => ({
        ...prev,
        enabled: false,
      }));
    }
  }, [
    timerMode,
    phaseSplitsEnabled,
    consistencyCoach.enabled,
    setPhaseSplitsEnabled,
  ]);

  // Persist consistency coach settings
  useEffect(() => {
    try {
      localStorage.setItem(
        "cubelab-consistency-coach",
        JSON.stringify(consistencyCoach)
      );
    } catch {}
  }, [consistencyCoach]);

  // Detect personal best achievements
  useEffect(() => {
    if (!lastSolveId || !history || history.length === 0) return;

    // Don't celebrate the same solve multiple times
    if (celebratedSolveIdRef.current === lastSolveId) return;

    // Delay detection slightly to ensure solve is saved
    const timer = setTimeout(() => {
      const pb = detectPersonalBest(history, lastSolveId);
      if (!pb) return;
      setCelebrationType(pb.type);
      setCelebrationTime(formatResult(pb.value, { average: pb.type !== "single" }));
      setShowCelebration(true);
      celebratedSolveIdRef.current = lastSolveId;
    }, 500);

    return () => clearTimeout(timer);
  }, [lastSolveId, history]);

  // Consistency Coach metronome
  const stopMetronome = useCallback(() => {
    if (metronomeRef.current) {
      clearInterval(metronomeRef.current);
      metronomeRef.current = null;
    }
  }, []);

  const startMetronome = useCallback(() => {
    stopMetronome();
    const frequency =
      consistencyCoach.sound === "tick"
        ? 2000
        : consistencyCoach.sound === "wood"
          ? 800
          : 1000;
    const type: OscillatorType =
      consistencyCoach.sound === "wood" ? "square" : "sine";
    const volume = (consistencyCoach.volume / 100) * 0.2;
    metronomeRef.current = setInterval(
      () => playTone(frequency, 0.05, volume, type),
      BPM_TO_MS(consistencyCoach.bpm)
    );
  }, [consistencyCoach, stopMetronome]);

  useEffect(() => stopMetronome, [stopMetronome]);

  /** Saves a finished attempt, or asks for the Multi-Blind result first. */
  const recordAttempt = useCallback(
    async (
      attempt: PendingMbld,
      extra: Pick<SolveInput, "splits" | "splitMethod" | "mbld"> = {}
    ) => {
      if (isMulti && !extra.mbld) {
        setPendingMbld({ ...attempt, attempted: mbldCubes });
        return;
      }
      setPendingMbld(null);
      setIsSavingSolve(true);
      setLastAttempt({
        rawMs: attempt.rawMs,
        penalty: attempt.penalty,
        inspectionPenalty: attempt.inspectionPenalty,
      });
      try {
        await onRecordSolve({
          time: attempt.rawMs,
          penalty: attempt.penalty,
          inspectionPenalty: attempt.inspectionPenalty,
          timerMode: attempt.timerMode,
          ...extra,
        });
      } catch (error) {
        console.error("Error completing solve:", error);
      } finally {
        setIsSavingSolve(false);
        setShowPenaltyButtons(attempt.timerMode === "normal");
      }
    },
    [isMulti, mbldCubes, onRecordSolve]
  );

  // The shared timer engine, configured with the Timer's rules
  const config = useMemo(
    () =>
      resolveTimerConfig("timer", event, {
        holdMs,
        inspectionEnabled,
        wcaEventRules,
        mbldCubes,
      }),
    [event, holdMs, inspectionEnabled, wcaEventRules, mbldCubes]
  );

  const timer = useCubeTimer({
    config,
    enabled: timerMode === "normal" && !pendingMbld && !isSavingSolve,
    keyboard: timerMode === "normal",
    blockKeys: () => showSettingsRef.current,
    onStart: (at) => {
      solveStartRef.current = at;
      splitsRef.current = [];
      setCurrentSplits([]);
      setCurrentPhaseIndex(0);
      setShowPenaltyButtons(false);
      setLastAttempt(null);
      if (consistencyCoach.enabled) startMetronome();
    },
    // Phase splits: a press while solving records the next phase; the last
    // phase stops the timer. Same for keyboard and touch.
    onRunningPress: () => {
      if (!phaseSplitsEnabled) return "stop";
      const method = getSplitMethod(selectedSplitMethod);
      const index = splitsRef.current.length;
      if (!method || index >= method.phases.length) return "stop";
      const split: PhaseSplit = {
        phase: method.phases[index].id,
        time: performance.now() - solveStartRef.current,
      };
      splitsRef.current = [...splitsRef.current, split];
      setCurrentSplits(splitsRef.current);
      setCurrentPhaseIndex(index + 1);
      playAlert();
      return index === method.phases.length - 1 ? "stop" : "split";
    },
    onStop: (result) => {
      stopMetronome();
      const splits = phaseSplitsEnabled ? splitsRef.current : [];
      void recordAttempt(
        {
          rawMs: result.rawMs,
          penalty: "none",
          inspectionPenalty: result.inspectionPenalty,
          timerMode: "normal",
        },
        {
          splits,
          splitMethod: phaseSplitsEnabled ? selectedSplitMethod : undefined,
        }
      );
    },
  });

  // Switching mode abandons an attempt in progress
  const prevTimerModeRef = useRef<TimerMode>(timerMode);
  useEffect(() => {
    if (prevTimerModeRef.current === timerMode) return;
    prevTimerModeRef.current = timerMode;
    timer.reset();
    stopMetronome();
    splitsRef.current = [];
    setCurrentSplits([]);
    setCurrentPhaseIndex(0);
    setShowPenaltyButtons(false);
    setIsSavingSolve(false);
    setPendingMbld(null);
  }, [timerMode, timer.reset, stopMetronome]);

  // A new event abandons the last attempt's readout, and any Multi-Blind
  // result still waiting to be entered: it belongs to the old event.
  const prevEventRef = useRef(event);
  useEffect(() => {
    if (prevEventRef.current === event) return;
    prevEventRef.current = event;
    timer.reset();
    stopMetronome();
    splitsRef.current = [];
    setCurrentSplits([]);
    setCurrentPhaseIndex(0);
    setShowPenaltyButtons(false);
    setLastAttempt(null);
    setPendingMbld(null);
  }, [event, timer.reset, stopMetronome]);

  // Focus mode follows inspection/solving; shortcuts follow any timer input
  const isFocusPhase = timer.inspecting || timer.phase === "running";
  useEffect(() => {
    onTimerStateChange?.(isFocusPhase && focusModeEnabled);
  }, [isFocusPhase, focusModeEnabled, onTimerStateChange]);

  useEffect(() => {
    onTimerActiveChange?.(timer.isActive);
  }, [timer.isActive, onTimerActiveChange]);

  // Alt+I (toggle manual timer) is a page-level shortcut handled here
  useEffect(() => {
    if (!registerShortcutHandler) return;
    registerShortcutHandler("toggle_manual_timer", () =>
      setTimerMode((mode) => (mode === "manual" ? "normal" : "manual"))
    );
    return () => registerShortcutHandler("toggle_manual_timer", null);
  }, [registerShortcutHandler]);

  // Penalty buttons edit the last solve through the shared penalty rules
  const handlePenalty = (command: PenaltyCommand) => {
    setLastAttempt((prev) => (prev ? markPenalty(prev, command) : prev));
    onApplyPenalty?.(command);
  };

  // Manual and Stackmat modes report a finished attempt here
  const handleManualOrStackmatSolveComplete = useCallback(
    async (time: number, penalty: Penalty, inspectionPenalty: Penalty = "none") => {
      await recordAttempt({ rawMs: time, penalty, inspectionPenalty, timerMode });
    },
    [recordAttempt, timerMode]
  );

  const lastResult = lastAttempt ? resolveResult(lastAttempt) : null;
  // Shown once stopped: the recorded attempt, or the engine's own result
  // while a Multi-Blind result is still being entered.
  const stoppedResult =
    lastResult ??
    (timer.result
      ? resolveResult({
          rawMs: timer.result.rawMs,
          penalty: "none",
          inspectionPenalty: timer.result.inspectionPenalty,
        })
      : null);

  const mbldAttempted = pendingMbld?.attempted ?? mbldCubes;
  const mbldForm = pendingMbld && (
    <MbldResultForm
      attempted={mbldAttempted}
      timeMs={pendingMbld.rawMs}
      isSaving={isSavingSolve}
      onSubmit={(solved) =>
        void recordAttempt(pendingMbld, {
          mbld: { solved, attempted: mbldAttempted },
        })
      }
      onDiscard={() => setPendingMbld(null)}
      dense={dense}
    />
  );

  const Shell = shell ?? TimerCardShell;

  return (
    <Shell
      actions={
        <IconButton
          size="sm"
          aria-label="Timer settings"
          icon={<Settings />}
          onClick={() => setShowSettings(!showSettings)}
        />
      }
    >
      <div ref={timerContentRef} className={contentClassName}>
        {/* Render timer based on selected mode */}
        {timerMode === "normal" && (
          <>
            <div
              className={cx(
                "relative",
                contentClassName && "flex-1 min-h-0 flex flex-col",
              )}
            >
              <TimerCore
                phase={timer.phase}
                inspecting={timer.inspecting}
                time={timer.displayMs}
                inspectionText={timer.inspectionText}
                inspectionRemainingMs={timer.inspectionRemainingMs}
                result={stoppedResult}
                statusText={timerStatusText(timer.phase, {
                  inspection: config.inspection !== null,
                  inspecting: timer.inspecting,
                })}
                className={coreClassName}
                // "Great solve! (SPACE for next)" is wrong while an MBLD
                // result is still waiting to be entered.
                hideStatusText={hideStatusText || Boolean(pendingMbld)}
                {...timer.pointerHandlers}
              >
                {/* Phase Split Indicator - Show during solving */}
                <PhaseIndicator
                  phaseSplitsEnabled={phaseSplitsEnabled}
                  isRunning={timer.phase === "running"}
                  selectedSplitMethod={selectedSplitMethod}
                  currentPhaseIndex={currentPhaseIndex}
                />

                {mbldForm}

                {/* Saving Indicator */}
                {timer.phase === "stopped" && isSavingSolve && (
                  <div
                    role="status"
                    className="flex items-center justify-center gap-2 py-2 text-(--text-secondary)"
                  >
                    <Spinner size="sm" className="text-(--primary)" />
                    <span className="text-sm font-inter">Saving time…</span>
                  </div>
                )}

                {/* Penalty Buttons */}
                {timer.phase === "stopped" && !isSavingSolve && !pendingMbld && lastAttempt && (
                  <PenaltyButtons
                    size={dense ? "sm" : "md"}
                    showPenaltyButtons={showPenaltyButtons}
                    currentPenalty={lastAttempt.penalty}
                    inspectionPenalty={lastAttempt.inspectionPenalty}
                    resultText={lastResult?.display}
                    onPenaltyChange={handlePenalty}
                  />
                )}
              </TimerCore>

              {/* Confetti Celebration */}
              <ConfettiCelebration
                show={showCelebration}
                achievementType={celebrationType}
                timeValue={celebrationTime}
                onComplete={() => setShowCelebration(false)}
                muted={mutePbSound}
              />
            </div>

            {/* Phase Results - Show after solve completion */}
            {timer.phase === "stopped" &&
              phaseSplitsEnabled &&
              currentSplits.length > 0 && (
                <PhaseResults
                  splits={currentSplits}
                  totalTime={timer.displayMs}
                  splitMethod={selectedSplitMethod}
                  className="mt-4"
                />
              )}
          </>
        )}

        {timerMode === "manual" && (
          <ManualTimerCore
            className={cx(
              contentClassName &&
                "flex-1 min-h-0 flex flex-col justify-center w-full max-w-lg mx-auto",
            )}
            onSolveComplete={handleManualOrStackmatSolveComplete}
            inspectionEnabled={config.inspection !== null}
            showCelebration={showCelebration}
            celebrationType={celebrationType}
            celebrationTime={celebrationTime}
            onCelebrationComplete={() => setShowCelebration(false)}
            celebrationMuted={mutePbSound}
          >
            {mbldForm}
          </ManualTimerCore>
        )}

        {timerMode === "stackmat" && (
          <StackmatTimerCore
            className={coreClassName}
            rootClassName={cx(
              contentClassName &&
                "flex-1 min-h-0 flex flex-col justify-center w-full max-w-lg mx-auto",
            )}
            onSolveComplete={handleManualOrStackmatSolveComplete}
            inspectionEnabled={config.inspection !== null}
            showCelebration={showCelebration}
            celebrationType={celebrationType}
            celebrationTime={celebrationTime}
            onCelebrationComplete={() => setShowCelebration(false)}
            celebrationMuted={mutePbSound}
          >
            {mbldForm}
          </StackmatTimerCore>
        )}
      </div>

      <TimerSettingsModal
        isOpen={showSettings}
        onClose={() => setShowSettings(false)}
        event={event}
        timerMode={timerMode}
        setTimerMode={setTimerMode}
        inspectionEnabled={inspectionEnabled}
        setInspectionEnabled={setInspectionEnabled}
        focusModeEnabled={focusModeEnabled}
        setFocusModeEnabled={setFocusModeEnabled}
        phaseSplitsEnabled={phaseSplitsEnabled}
        setPhaseSplitsEnabled={setPhaseSplitsEnabled}
        selectedSplitMethod={selectedSplitMethod}
        setSelectedSplitMethod={setSelectedSplitMethod}
        consistencyCoach={consistencyCoach}
        setConsistencyCoach={setConsistencyCoach}
        mutePbSound={mutePbSound}
        setMutePbSound={setMutePbSound}
        extendedStatsVisibility={
          extendedStatsVisibility || DEFAULT_EXTENDED_STATS
        }
        onToggleExtendedStat={onToggleExtendedStat || (() => {})}
      />
    </Shell>
  );
}

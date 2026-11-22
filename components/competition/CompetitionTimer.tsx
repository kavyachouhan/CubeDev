"use client";

import { useEffect, useMemo, useState } from "react";
import { useTheme } from "@/lib/theme-context";
import { Button } from "@/components/ui/Button";
import {
  formatResult,
  resolveResult,
  type Penalty,
} from "@/lib/cubing/penalty";
import type { TimerPhase } from "@/lib/cubing/timer-machine";
import { resolveTimerConfig, timerStatusText } from "@/lib/cubing/timer-presets";
import {
  useCompetitionWcaRulesSetting,
  useHoldDelaySetting,
} from "@/lib/cubing/timer-settings";
import { useCubeTimer } from "@/lib/cubing/use-cube-timer";

interface CompetitionTimerProps {
  /** Event of the round: decides WCA event rules (BLD inspection, MBLD limit). */
  event: string;
  /** Multi-Blind cubes attempted, for the time limit. */
  mbldCubes?: number;
  onSolveComplete: (
    time: number,
    penalty: Penalty,
    inspectionPenalty: Penalty
  ) => void;
  /** Atmosphere: the display starts updating after a short random lag. */
  timerDelay?: boolean;
  soundEnabled?: boolean;
  isDisabled?: boolean;
  onStateChange?: (state: TimerPhase) => void;
}

/**
 * The competition timer: the shared timer engine with the competition
 * preset (inspection always on, WCA event rules by default). The confirm
 * step, where the judge's penalty is chosen, is the competition-specific part.
 */
export default function CompetitionTimer({
  event,
  mbldCubes,
  onSolveComplete,
  timerDelay = false,
  soundEnabled = true,
  isDisabled = false,
  onStateChange,
}: CompetitionTimerProps) {
  const { timerUpdateMode, reduceMotion } = useTheme();
  const [holdMs] = useHoldDelaySetting();
  const [competitionWcaRules] = useCompetitionWcaRulesSetting();
  const [displayLagMs, setDisplayLagMs] = useState(0);

  const config = useMemo(
    () =>
      resolveTimerConfig("competition", event, {
        holdMs,
        competitionWcaRules,
        mbldCubes,
      }),
    [event, holdMs, competitionWcaRules, mbldCubes]
  );

  const timer = useCubeTimer({
    config,
    enabled: !isDisabled,
    sounds: soundEnabled,
    onStart: () => setDisplayLagMs(timerDelay ? Math.random() * 50 : 0),
  });

  // Notify parent of state changes
  useEffect(() => {
    onStateChange?.(timer.inspecting ? "inspection" : timer.phase);
  }, [timer.phase, timer.inspecting, onStateChange]);

  const result = timer.result;
  const inspectionDnf = result?.endedBy === "inspection-dnf";

  // Confirm the attempt with the judge's penalty
  const confirmSolve = (penalty: Penalty) => {
    if (!result) return;
    onSolveComplete(result.rawMs, penalty, result.inspectionPenalty);
    timer.reset();
  };

  const formatTimeSecondsOnly = (ms: number): string => {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return minutes > 0
      ? `${minutes}:${secs.toString().padStart(2, "0")}`
      : secs.toString();
  };

  const getDisplayTime = () => {
    if (timer.inspecting) return timer.inspectionText;
    if (inspectionDnf) return "DNF";
    if (timer.phase === "running") {
      const shown = Math.max(0, timer.displayMs - displayLagMs);
      if (timerUpdateMode === "seconds") return formatTimeSecondsOnly(shown);
      return formatResult(shown);
    }
    return formatResult(timer.displayMs);
  };

  const getTimerColor = () => {
    if (timer.inspecting && timer.phase === "inspection") {
      if (timer.inspectionRemainingMs <= 3_000) return "text-(--error)";
      if (timer.inspectionRemainingMs <= 8_000) return "text-(--warning)";
      return "text-(--timer-ready)";
    }
    switch (timer.phase) {
      case "holding":
        return "text-(--warning)";
      case "ready":
        return "text-(--timer-ready)";
      case "running":
        return "text-(--timer-running)";
      case "stopped":
        return "text-(--primary)";
      default:
        return "text-(--text-muted)";
    }
  };

  const statusText =
    timer.phase === "stopped"
      ? "Confirm your solve below"
      : timerStatusText(timer.phase, {
          inspection: config.inspection !== null,
          inspecting: timer.inspecting,
        });

  const livePenalty =
    timer.inspecting && timer.inspectionPenalty !== "none"
      ? timer.inspectionPenalty
      : null;

  return (
    <div className="space-y-4">
      {/* Timer Display */}
      <div
        className={`timer-card relative overflow-hidden cursor-pointer select-none ${
          isDisabled ? "opacity-50 pointer-events-none" : ""
        }`}
        {...timer.pointerHandlers}
        onContextMenu={(e) => e.preventDefault()}
        style={{
          userSelect: "none",
          WebkitUserSelect: "none",
          touchAction: "none",
        }}
      >
        {/* Hold Progress Bar */}
        {timer.holdProgress > 0 && (
          <div
            className="absolute top-0 left-0 h-1 bg-(--timer-ready) transition-all duration-75"
            style={{ width: `${timer.holdProgress * 100}%` }}
          />
        )}

        <div className="py-8 sm:py-12 text-center">
          {/* Main Timer Display */}
          <div
            className={`font-mono timer-text font-bold tabular-nums ${getTimerColor()} transition-colors duration-200`}
            style={{
              animation:
                timer.phase === "running" &&
                timerUpdateMode === "solving" &&
                !reduceMotion
                  ? "pulse 2s infinite"
                  : "none",
            }}
          >
            {getDisplayTime()}
          </div>

          {/* Inspection Penalty Warning */}
          {livePenalty && (
            <div className="mt-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-(--error)/10 border border-(--error)/30">
              <span className="text-sm font-medium text-(--error)">
                {livePenalty} Inspection Penalty
              </span>
            </div>
          )}

          {/* Status Text */}
          <div className="mt-4 text-sm text-(--text-secondary)">
            {statusText}
          </div>
        </div>
      </div>

      {/* Confirm the result - once per attempt */}
      {timer.phase === "stopped" && result && (
        <div className="timer-card">
          <h3 className="text-sm font-medium text-(--text-primary) mb-4 text-center">
            Confirm Result
          </h3>
          {inspectionDnf ? (
            <>
              <p className="text-center mb-4 text-sm text-(--error)">
                DNF: the solve was not started within 17 seconds of inspection
              </p>
              <div className="flex justify-center">
                <Button variant="danger" onClick={() => confirmSolve("none")}>
                  Confirm DNF
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="text-center mb-4">
                <span className="text-2xl font-mono font-bold text-(--text-primary)">
                  {formatResult(result.rawMs)}
                </span>
                {result.inspectionPenalty !== "none" && (
                  <span className="ml-2 text-sm text-(--warning)">
                    + {result.inspectionPenalty} inspection
                  </span>
                )}
              </div>
              <div className="flex flex-col sm:flex-row gap-3 justify-center">
                {(["none", "+2", "DNF"] as const).map((penalty) => (
                  <Button
                    key={penalty}
                    variant={
                      penalty === "none"
                        ? "success"
                        : penalty === "+2"
                          ? "warning"
                          : "danger"
                    }
                    onClick={() => confirmSolve(penalty)}
                  >
                    {penalty === "none"
                      ? "OK"
                      : penalty === "+2"
                        ? "+2 Penalty"
                        : "DNF"}
                    {penalty !== "DNF" && result.inspectionPenalty === "+2" && (
                      <span className="ml-1 opacity-80">
                        ({
                          resolveResult({
                            rawMs: result.rawMs,
                            penalty,
                            inspectionPenalty: result.inspectionPenalty,
                          }).display.split(" = ")[1]
                        })
                      </span>
                    )}
                  </Button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

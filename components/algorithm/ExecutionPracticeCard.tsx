"use client";

import { useEffect, useMemo } from "react";
import { Play, AlertTriangle } from "lucide-react";
import CubeVisualizer3D from "./CubeVisualizer3D";
import type { PuzzleID } from "@/lib/cubing/events";
import { formatResult } from "@/lib/cubing/penalty";
import { resolveTimerConfig } from "@/lib/cubing/timer-presets";
import { useHoldDelaySetting } from "@/lib/cubing/timer-settings";
import { useCubeTimer } from "@/lib/cubing/use-cube-timer";

interface ExecutionPracticeCardProps {
  caseName: string;
  algorithm: string;
  setupMoves: string;
  puzzleType?: PuzzleID; // "3x3x3", "2x2x2", etc.
  onComplete: (timeMs: number) => void;
  hasStarted?: boolean;
  onStart?: () => void;
  isCustomAlgorithm?: boolean; // Whether this is a user-created custom algorithm
  hasValidNotation?: boolean; // Whether notation is compatible with 3D player
}

export default function ExecutionPracticeCard({
  caseName,
  algorithm,
  setupMoves,
  puzzleType = "3x3x3",
  onComplete,
  hasStarted = false,
  onStart,
  hasValidNotation = true,
}: ExecutionPracticeCardProps) {
  const [holdMs] = useHoldDelaySetting();
  // The shared timer with the trainer preset: a 15s countdown that starts
  // the solve, and no WCA penalties.
  const config = useMemo(
    () => resolveTimerConfig("trainer", "333", { holdMs }),
    [holdMs],
  );
  const timer = useCubeTimer({
    config,
    enabled: hasStarted,
    keyboard: hasStarted,
    sounds: false,
  });
  const { reset } = timer;

  // Reset when the case changes
  useEffect(() => {
    if (hasStarted) reset();
  }, [caseName, hasStarted, reset]);

  const executionTime = timer.result?.rawMs ?? null;
  const finished = timer.phase === "stopped";

  const handleNext = () => {
    if (executionTime !== null) {
      onComplete(executionTime);
    }
  };

  const getTimerColor = () => {
    if (timer.inspecting && timer.phase === "inspection") {
      if (timer.inspectionRemainingMs <= 3_000) return "text-(--error)";
      if (timer.inspectionRemainingMs <= 8_000) return "text-(--warning)";
      return "text-(--success)";
    }
    switch (timer.phase) {
      case "holding":
        return "text-(--warning)";
      case "ready":
        return "text-(--success)";
      case "running":
        return "text-(--primary)";
      case "stopped":
        return "text-(--success)";
      default:
        return "text-(--text-muted)";
    }
  };

  const getStatusText = () => {
    if (timer.inspecting) {
      return timer.phase === "inspection"
        ? "Inspection - Hold SPACE/touch when ready"
        : timer.phase === "ready"
          ? "Release to start timer"
          : "Keep holding…";
    }
    switch (timer.phase) {
      case "idle":
        return "Press SPACE or touch to start inspection";
      case "holding":
        return "Release to start inspection";
      case "ready":
        return "Release to start timer";
      case "running":
        return "Press SPACE or touch to stop";
      case "stopped":
        return "Click Next Case to continue";
      default:
        return "";
    }
  };

  const display = timer.inspecting
    ? timer.phase === "inspection"
      ? (timer.inspectionRemainingMs / 1000).toFixed(2)
      : "Ready"
    : timer.phase === "holding" || timer.phase === "ready"
      ? "Ready"
      : formatResult(timer.displayMs);

  return (
    <div className="w-full max-w-2xl mx-auto">
      <div className="timer-card">
        {/* Start Practice Prompt */}
        {!hasStarted && onStart && (
          <div className="text-center py-12">
            <Play className="w-16 h-16 text-(--primary) mx-auto mb-4" />
            <h3 className="text-2xl font-bold text-(--text-primary) font-statement mb-2">
              Execution Drill
            </h3>
            <p className="text-(--text-muted) mb-6 max-w-md mx-auto">
              Practice executing algorithms as fast as possible. Focus on smooth
              fingertricks and muscle memory.
            </p>
            <button
              onClick={onStart}
              className="px-8 py-4 bg-(--primary) hover:bg-(--primary-hover) text-(--on-primary) rounded-(--radius-control) transition-colors font-medium text-lg"
            >
              Start Execution Drill
            </button>
          </div>
        )}

        {/* Practice Content */}
        {hasStarted && (
          <>
            {/* Case Info */}
            <div className="text-center mb-6">
              <h3 className="text-3xl font-bold text-(--primary) font-statement mb-2">
                {caseName}
              </h3>
              <div className="inline-block px-4 py-2 bg-(--surface-elevated) rounded-(--radius-control)">
                <p className="text-sm text-(--text-muted) mb-1">
                  Algorithm
                </p>
                <p className="text-lg font-mono text-(--text-primary)">
                  {algorithm}
                </p>
              </div>
            </div>

            {/* Cube Visualization */}
            <div className="mb-6">
              {hasValidNotation ? (
                <CubeVisualizer3D
                  algorithm={setupMoves}
                  puzzle={puzzleType}
                  autoPlay={false}
                  showControls={true}
                  height="300px"
                />
              ) : (
                <div className="bg-(--surface-elevated) rounded-(--radius-control) border border-(--border) p-6 min-h-62.5 flex flex-col items-center justify-center">
                  <div className="flex items-center gap-2 mb-4">
                    <AlertTriangle className="w-4 h-4 text-(--warning)" />
                    <span className="text-xs text-(--warning)/80">
                      Non-standard notation
                    </span>
                  </div>
                  <p className="font-mono text-lg text-(--text-primary) text-center break-all leading-relaxed">
                    {setupMoves}
                  </p>
                  <p className="text-xs text-(--text-muted) mt-4 text-center">
                    Preview unavailable - practice by executing the algorithm
                    above
                  </p>
                </div>
              )}
            </div>

            {/* Timer Display */}
            <div
              className="mb-6"
              {...timer.pointerHandlers}
              onContextMenu={(e) => e.preventDefault()}
              style={{
                userSelect: "none",
                WebkitUserSelect: "none",
                touchAction: "none",
              }}
            >
              <div className="text-center min-h-50 flex flex-col justify-center cursor-pointer">
                <div
                  className={`text-6xl font-bold font-mono ${getTimerColor()} mb-4 transition-colors`}
                >
                  {display}
                </div>

                <p className="text-sm text-(--text-secondary) mb-4">
                  {getStatusText()}
                </p>

                {/* Manual buttons */}
                {finished && (
                  <div className="flex gap-2 justify-center mt-4">
                    <button
                      onClick={handleNext}
                      className="inline-flex items-center gap-2 px-6 py-3 bg-(--primary) hover:bg-(--primary-hover) text-(--on-primary) rounded-(--radius-control) transition-colors font-medium"
                    >
                      Next Case
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Tips */}
            {timer.phase === "idle" && (
              <div className="p-4 bg-(--surface-elevated) rounded-(--radius-control)">
                <h4 className="text-sm font-semibold text-(--text-primary) mb-2">
                  Tips:
                </h4>
                <ul className="space-y-1 text-sm text-(--text-secondary)">
                  <li>• Focus on smooth fingertricks and muscle memory</li>
                  <li>• Try to minimize pauses between moves</li>
                  <li>• Practice until you can execute without thinking</li>
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
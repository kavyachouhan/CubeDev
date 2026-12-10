"use client";

import { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { useTheme } from "@/lib/theme-context";
import { formatResult } from "@/lib/cubing/penalty";
import type { TimerPhase } from "@/lib/cubing/timer-machine";

interface TimerCoreProps {
  phase: TimerPhase;
  /** Inspection is counting (also while holding to start the solve). */
  inspecting: boolean;
  /** Raw solve time to show. */
  time: number;
  /** Inspection readout: seconds left, then "+2", then "DNF". */
  inspectionText: string;
  inspectionRemainingMs: number;
  /** The recorded attempt's penalties, once stopped. */
  result?: { isDnf: boolean; plusTwoMs: number } | null;
  statusText: string;
  children?: ReactNode;
  onTouchStart: (e: React.TouchEvent | React.MouseEvent) => void;
  onTouchEnd: (e: React.TouchEvent | React.MouseEvent) => void;
  onMouseDown: (e: React.TouchEvent | React.MouseEvent) => void;
  onMouseUp: (e: React.TouchEvent | React.MouseEvent) => void;
  /** Hides the "hold to start" helper line once it stops being useful. */
  hideStatusText?: boolean;
  /**
   * Replaces the default sizing. The compact layout fills a grid row
   * instead of reserving a fixed minimum height.
   */
  className?: string;
}

export default function TimerCore({
  phase,
  inspecting,
  time,
  inspectionText,
  inspectionRemainingMs,
  result,
  statusText,
  children,
  onTouchStart,
  onTouchEnd,
  onMouseDown,
  onMouseUp,
  className,
  hideStatusText,
}: TimerCoreProps) {
  const { timerUpdateMode, reduceMotion } = useTheme();

  // Format time for "seconds only" mode
  const formatTimeSecondsOnly = (timeMs: number) => {
    const seconds = Math.floor(timeMs / 1000);
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return mins > 0
      ? `${mins}:${secs.toString().padStart(2, "0")}`
      : secs.toString();
  };

  const getDisplayTime = () => {
    if (phase === "stopped" && result) {
      return result.isDnf ? "DNF" : formatResult(time + result.plusTwoMs);
    }
    if (phase === "running" && timerUpdateMode === "seconds") {
      return formatTimeSecondsOnly(time);
    }
    return formatResult(time);
  };

  const showSolvingText = phase === "running" && timerUpdateMode === "solving";
  const showInspectingText = inspecting && timerUpdateMode === "solving";

  const getTimerColor = () => {
    if (inspecting) {
      if (phase === "holding") return "text-(--warning)";
      if (phase === "ready") return "text-(--timer-ready)";
      if (inspectionRemainingMs <= 3_000) return "text-(--timer-running)";
      if (inspectionRemainingMs <= 8_000) return "text-(--warning)";
      return "text-(--timer-ready)";
    }
    switch (phase) {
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

  const penaltyLabel =
    phase === "stopped" && result
      ? result.isDnf
        ? "DNF Applied"
        : result.plusTwoMs > 0
          ? `+${result.plusTwoMs / 1000} Penalty Applied`
          : null
      : null;

  return (
    <div
      className={cx(
        "text-center flex flex-col justify-center",
        className ??
          "space-y-6 min-h-[280px] sm:min-h-[320px] md:min-h-[360px]",
      )}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onMouseDown={onMouseDown}
      onMouseUp={onMouseUp}
      onContextMenu={(e) => e.preventDefault()} // Disable context menu on long press
      style={{
        userSelect: "none",
        WebkitUserSelect: "none",
        touchAction: "none", // Disable double-tap to zoom
      }}
    >
      {/* Main Timer Display */}
      {showSolvingText || showInspectingText ? (
        <div
          key={showSolvingText ? "solving-text" : "inspecting-text"}
          className={`font-bold text-3xl sm:text-4xl md:text-5xl ${getTimerColor()} font-inter cursor-pointer select-none py-4`}
          style={{
            animation: reduceMotion ? "none" : "fadeIn 0.3s ease-in",
          }}
        >
          {showSolvingText ? "Solving..." : "Inspecting..."}
        </div>
      ) : (
        <div
          key="timer-display"
          className={`font-bold timer-text ${getTimerColor()} transition-all duration-300 font-mono cursor-pointer select-none py-4`}
        >
          {inspecting ? inspectionText : getDisplayTime()}
        </div>
      )}

      {!reduceMotion && (
        <style jsx>{`
          @keyframes fadeIn {
            from {
              opacity: 0;
              transform: scale(0.95);
            }
            to {
              opacity: 1;
              transform: scale(1);
            }
          }
        `}</style>
      )}

      {children}

      {/* Penalty Indicator */}
      {penaltyLabel && (
        <div
          className={`text-xs font-semibold px-2 py-1 rounded-full transition-all duration-300 ${
            result?.isDnf
              ? "bg-(--error)/10 text-(--error) border border-(--error)/30"
              : "bg-(--warning)/10 text-(--warning) border border-(--warning)/30"
          }`}
        >
          {penaltyLabel}
        </div>
      )}

      {/* Status Text */}
      {!hideStatusText && (
        <div className="text-sm text-(--text-secondary) font-inter select-none px-4 text-balance">
          {statusText}
        </div>
      )}
    </div>
  );
}

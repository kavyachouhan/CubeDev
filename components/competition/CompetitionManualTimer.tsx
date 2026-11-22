"use client";

import ManualTimerCore from "@/components/timer/ManualTimerCore";
import type { Penalty } from "@/lib/cubing/penalty";

interface CompetitionManualTimerProps {
  onSolveComplete: (
    time: number,
    penalty: Penalty,
    inspectionPenalty: Penalty
  ) => void;
  inspectionEnabled?: boolean;
  isDisabled?: boolean;
  onStateChange?: (state: "idle" | "input" | "inspecting") => void;
}

/**
 * Manual time entry for competition rounds: the Timer's manual entry (same
 * parser, same WCA inspection with +2/DNF) inside a competition card.
 */
export default function CompetitionManualTimer({
  onSolveComplete,
  inspectionEnabled = true,
  isDisabled = false,
  onStateChange,
}: CompetitionManualTimerProps) {
  return (
    <div className="timer-card">
      <ManualTimerCore
        onSolveComplete={(time, penalty, inspectionPenalty = "none") =>
          onSolveComplete(time, penalty, inspectionPenalty)
        }
        inspectionEnabled={inspectionEnabled}
        isDisabled={isDisabled}
        onStateChange={onStateChange}
      />
    </div>
  );
}

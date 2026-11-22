"use client";

import { useMemo, useState } from "react";
import type { SyntheticEvent } from "react";
import { Button } from "@/components/ui/Button";
import PenaltyButtons from "@/components/timer/PenaltyButtons";
import TimerCore from "@/components/timer/TimerCore";
import {
  markPenalty,
  resolveResult,
  type AttemptFacts,
  type Penalty,
} from "@/lib/cubing/penalty";
import { resolveTimerConfig, timerStatusText } from "@/lib/cubing/timer-presets";
import { useHoldDelaySetting } from "@/lib/cubing/timer-settings";
import { useCubeTimer } from "@/lib/cubing/use-cube-timer";

// The card arms the timer on pointer events, so controls inside it must not
// let those bubble or tapping Save would start the next solve.
const stopTimerEvent = (e: SyntheticEvent) => e.stopPropagation();

interface RoomTimerProps {
  /** Raw time plus the manual and inspection penalties, kept separate. */
  onSolveComplete: (
    time: number,
    penalty: Penalty,
    inspectionPenalty: Penalty,
  ) => void;
  /** The room's event: WCA event rules always apply in rooms. */
  event: string;
  scramble: string;
  solveNumber: number;
  totalSolves: number;
  isDisabled?: boolean;
}

/**
 * The Challenge Room timer: the shared timer engine with the room preset.
 * WCA event rules always apply here (15s inspection with +2/DNF, none for
 * blindfolded events) so every participant plays by the same rules. The
 * room-specific part is the confirm-and-save step.
 */
export default function RoomTimer({
  onSolveComplete,
  event,
  solveNumber,
  totalSolves,
  isDisabled = false,
}: RoomTimerProps) {
  const [holdMs] = useHoldDelaySetting();
  // The finished attempt waiting to be saved
  const [attempt, setAttempt] = useState<AttemptFacts | null>(null);

  const config = useMemo(
    () => resolveTimerConfig("room", event, { holdMs }),
    [event, holdMs],
  );

  const timer = useCubeTimer({
    config,
    enabled: !isDisabled && !attempt,
    keyboard: !isDisabled,
    onStop: (result) =>
      setAttempt({
        rawMs: result.rawMs,
        penalty: "none",
        inspectionPenalty: result.inspectionPenalty,
      }),
  });

  const result = attempt ? resolveResult(attempt) : null;

  // Confirm and submit solve
  const handleConfirmSolve = () => {
    if (!attempt) return;
    onSolveComplete(
      attempt.rawMs,
      attempt.penalty,
      attempt.inspectionPenalty ?? "none",
    );
    setAttempt(null);
    timer.reset();
  };

  const statusText = isDisabled
    ? "Timer disabled - complete current solve first"
    : attempt
      ? "Select penalty and click Save to record this solve"
      : timerStatusText(timer.phase, {
          inspection: config.inspection !== null,
          inspecting: timer.inspecting,
        });

  return (
    <div className="timer-card">
      <div className="flex items-center justify-between mb-6">
        <h3 className="text-lg font-semibold text-(--text-primary) font-statement">
          Solve {solveNumber} of {totalSolves}
        </h3>
      </div>

      <div
        className={
          isDisabled || attempt ? "opacity-50 pointer-events-none" : undefined
        }
      >
        <TimerCore
          phase={timer.phase}
          inspecting={timer.inspecting}
          time={timer.displayMs}
          inspectionText={timer.inspectionText}
          inspectionRemainingMs={timer.inspectionRemainingMs}
          result={result}
          statusText={statusText}
          className="space-y-6 min-h-50"
          {...timer.pointerHandlers}
        />
      </div>

      {/* Penalty Selection */}
      {attempt && result && (
        <div className="space-y-4 mt-6">
          <div className="text-center">
            <p className="type-caption mb-3">Select penalty for this solve:</p>
          </div>
          <PenaltyButtons
            showPenaltyButtons
            currentPenalty={attempt.penalty}
            inspectionPenalty={attempt.inspectionPenalty}
            resultText={result.display}
            onPenaltyChange={(command) =>
              setAttempt((prev) => (prev ? markPenalty(prev, command) : prev))
            }
          />

          {/* Save */}
          <div className="flex justify-center">
            <Button
              className="w-full sm:w-auto"
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                handleConfirmSolve();
              }}
              onTouchStart={stopTimerEvent}
              onTouchEnd={stopTimerEvent}
              onMouseDown={stopTimerEvent}
              onMouseUp={stopTimerEvent}
            >
              Save solve
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

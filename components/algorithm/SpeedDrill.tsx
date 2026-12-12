"use client";

import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { AlgorithmRef } from "@/convex/trainerModel";
import { Button, Card, CardHeader, StatTile, useToast } from "@/components/ui";
import { formatSeconds } from "@/lib/algorithms/format";
import { setupFor } from "@/lib/algorithms/setup";
import { cx } from "@/lib/cx";
import { formatResult } from "@/lib/cubing/penalty";
import { resolveTimerConfig } from "@/lib/cubing/timer-presets";
import { useHoldDelaySetting } from "@/lib/cubing/timer-settings";
import { useCubeTimer } from "@/lib/cubing/use-cube-timer";
import { logger } from "@/lib/logger";

const STATUS: Record<string, { text: string; color: string }> = {
  idle: { text: "Hold Space or the timer, then release to start", color: "text-(--text-primary)" },
  holding: { text: "Keep holding…", color: "text-(--timer-inspection)" },
  ready: { text: "Release to start", color: "text-(--timer-ready)" },
  running: { text: "Press any key or tap to stop", color: "text-(--timer-running)" },
  stopped: { text: "Set the case up again and go for another", color: "text-(--timer-stopped)" },
};

interface SpeedDrillProps {
  algorithmRef: AlgorithmRef;
  notation: string;
  /** Saved times from earlier drills (ms). */
  previousTimes: number[];
  onClose: () => void;
}

/** Timed repetitions of one algorithm. Trains the hands; never moves the schedule. */
export default function SpeedDrill({
  algorithmRef,
  notation,
  previousTimes,
  onClose,
}: SpeedDrillProps) {
  const toast = useToast();
  const recordExecution = useMutation(api.trainer.recordExecution);
  const [reps, setReps] = useState<number[]>([]);
  // Fixed at the start, so the comparison isn't against this drill's own times.
  const [baseline] = useState(() =>
    previousTimes.length > 0
      ? previousTimes.reduce((a, b) => a + b, 0) / previousTimes.length
      : null,
  );
  const [holdMs] = useHoldDelaySetting();
  const config = useMemo(
    () => resolveTimerConfig("trainer", "333", { holdMs, inspectionEnabled: false }),
    [holdMs],
  );
  const timer = useCubeTimer({
    config,
    sounds: false,
    onStop: ({ rawMs }) => {
      setReps((current) => [...current, rawMs]);
      recordExecution({ ref: algorithmRef, timeMs: rawMs }).catch((error) => {
        logger.error("algorithm_trainer.execution_failed", { error: String(error) });
        toast.error("That time couldn't be saved.");
      });
    },
  });

  const setup = setupFor(notation);
  const average = reps.length > 0 ? reps.reduce((a, b) => a + b, 0) / reps.length : null;
  const status = STATUS[timer.phase] ?? STATUS.idle;

  return (
    <Card variant="static">
      <CardHeader
        title="Speed drill"
        description="Timed repetitions for smoother execution. Your review schedule doesn't change."
        actions={
          <Button variant="secondary" size="sm" onClick={onClose}>
            Done
          </Button>
        }
      />
      <div className="space-y-1 text-center">
        <p className="type-time text-base sm:text-lg wrap-break-word">{notation}</p>
        {setup && (
          <p className="type-caption">
            Set up from solved: <span className="type-time wrap-break-word">{setup}</span>
          </p>
        )}
      </div>
      <div
        {...timer.pointerHandlers}
        onContextMenu={(event) => event.preventDefault()}
        className="my-4 py-10 text-center select-none touch-none cursor-pointer rounded-(--radius-panel) bg-(--surface-elevated) border border-(--border)"
      >
        <div className={cx("type-time text-5xl sm:text-6xl font-bold", status.color)}>
          {formatResult(timer.displayMs)}
        </div>
        <p className="type-caption mt-3" aria-live="polite">
          {status.text}
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3">
        <StatTile mobileLayout="row" label="Reps" mono={false} value={reps.length} />
        <StatTile
          mobileLayout="row"
          label="Best"
          value={reps.length > 0 ? formatSeconds(Math.min(...reps)) : "–"}
        />
        <StatTile
          mobileLayout="row"
          label="Average"
          value={average !== null ? formatSeconds(average) : "–"}
          hint={baseline !== null ? `Before: ${formatSeconds(baseline)}` : undefined}
        />
      </div>
    </Card>
  );
}

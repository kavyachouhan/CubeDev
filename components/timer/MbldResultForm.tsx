"use client";

import { useState, type SyntheticEvent } from "react";
import { Check } from "lucide-react";
import { cx } from "@/lib/cx";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { formatMbldResult, mbldScore } from "@/lib/cubing/penalty";

interface MbldResultFormProps {
  /** Cubes attempted (the scramble counter). */
  attempted: number;
  /** Time of the attempt in ms. */
  timeMs: number;
  onSubmit: (solved: number) => void;
  /** Discard the attempt instead of saving it. */
  onDiscard?: () => void;
  isSaving?: boolean;
  /** Tighter spacing for the compact layout, where it shares the timer card. */
  dense?: boolean;
}

// The timer arms on pointer events anywhere on its surface; keep the form's
// taps to itself so entering a result cannot start the next attempt.
const stop = (e: SyntheticEvent) => e.stopPropagation();

/**
 * Multi-Blind result entry after the timer stops: how many of the attempted
 * cubes were solved. Shows the result and score as WCA records it (9f2+,
 * 9f12c), e.g. "3/4 40:30".
 */
export default function MbldResultForm({
  attempted,
  timeMs,
  onSubmit,
  onDiscard,
  isSaving,
  dense = false,
}: MbldResultFormProps) {
  const [solved, setSolved] = useState(attempted);
  const result = { solved, attempted, timeMs };
  const { points, isDnf } = mbldScore(result);

  return (
    <div
      // The compact layout steps its phone preview aside while this is open
      data-mbld-entry=""
      className={cx(
        "mx-auto w-full max-w-sm rounded-(--radius-panel) border border-(--border) bg-(--surface-elevated) text-left",
        dense ? "p-3 space-y-2" : "p-4 space-y-3",
      )}
      onTouchStart={stop}
      onTouchEnd={stop}
      onMouseDown={stop}
      onMouseUp={stop}
      onKeyDown={stop}
      onKeyUp={stop}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="type-label">Cubes solved</p>
        <NumberStepper
          size="sm"
          aria-label="Cubes solved"
          value={solved}
          onChange={setSolved}
          min={0}
          max={attempted}
          suffix={`/ ${attempted}`}
          disabled={isSaving}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 min-w-0" aria-live="polite">
          <span className="type-time text-sm text-(--text-primary) whitespace-nowrap">
            {formatMbldResult(result)}
          </span>
          {isDnf ? (
            <Badge tone="danger" size="sm">
              DNF
            </Badge>
          ) : (
            <Badge tone="primary" size="sm">
              {points} pt{points === 1 ? "" : "s"}
            </Badge>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {onDiscard && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onDiscard}
              disabled={isSaving}
            >
              Discard
            </Button>
          )}
          <Button
            size="sm"
            onClick={() => onSubmit(solved)}
            loading={isSaving}
            loadingText="Saving…"
            iconLeft={<Check className="w-4 h-4" />}
          >
            Save
          </Button>
        </div>
      </div>

      {isDnf && (
        <p className="type-caption">
          WCA needs at least 2 cubes solved and a score of 0 or more.
        </p>
      )}
    </div>
  );
}

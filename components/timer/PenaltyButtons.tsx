"use client";

import type { SyntheticEvent } from "react";
import { Check, X } from "lucide-react";
import { cx } from "@/lib/cx";
import type { Penalty, PenaltyCommand } from "@/lib/cubing/penalty";

interface PenaltyButtonsProps {
  showPenaltyButtons: boolean;
  /** The manual penalty; the buttons only ever edit this one. */
  currentPenalty: Penalty;
  /** Penalty the timer applied for overrunning inspection, shown separately. */
  inspectionPenalty?: Penalty;
  /** "T + X = F" for the attempt, shown when any penalty applies. */
  resultText?: string;
  onPenaltyChange: (command: PenaltyCommand) => void;
  /** "sm" keeps them out of the way where vertical space is scarce. */
  size?: "sm" | "md";
}

// The timer starts on pointer/touch anywhere on the card; these buttons must
// not leak those events or tapping a penalty would arm the next solve.
const stop = (e: SyntheticEvent) => e.stopPropagation();
const pointerGuards = {
  onTouchStart: stop,
  onTouchEnd: stop,
  onMouseDown: stop,
  onMouseUp: stop,
};

export default function PenaltyButtons({
  showPenaltyButtons,
  currentPenalty,
  inspectionPenalty = "none",
  resultText,
  onPenaltyChange,
  size = "md",
}: PenaltyButtonsProps) {
  if (!showPenaltyButtons) return null;

  // Toggling a button off clears only the manual penalty, so an inspection
  // +2 stays applied; "Waive" is the explicit OK that clears both.
  const toggle = (penalty: "+2" | "DNF") =>
    onPenaltyChange(currentPenalty === penalty ? "clear" : penalty);

  const options = [
    { value: "+2" as const, label: "+2", tone: "plus2" },
    { value: "DNF" as const, label: "DNF", tone: "dnf" },
  ];
  const hasPenalty = currentPenalty !== "none" || inspectionPenalty !== "none";

  return (
    <div className="flex flex-col items-center gap-2">
      {inspectionPenalty !== "none" && (
        <div
          className={cx(
            "inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold",
            inspectionPenalty === "DNF"
              ? "border-(--error)/30 bg-(--error)/10 text-(--error)"
              : "border-(--warning)/30 bg-(--warning)/10 text-(--warning)",
          )}
        >
          Inspection {inspectionPenalty}
          <button
            type="button"
            className="inline-flex items-center gap-1 underline-offset-2 hover:underline"
            aria-label="Waive the inspection penalty"
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              onPenaltyChange("OK");
            }}
            {...pointerGuards}
          >
            <X className="w-3 h-3" aria-hidden />
            Waive
          </button>
        </div>
      )}

      <div
        role="group"
        aria-label="Penalty for this solve"
        className={cx("flex justify-center", size === "sm" ? "gap-2" : "gap-3")}
      >
        {options.map(({ value, label, tone }) => {
          const active = currentPenalty === value;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={active}
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                toggle(value);
              }}
              {...pointerGuards}
              className={cx(
                "inline-flex items-center justify-center gap-1.5 rounded-(--radius-control) text-(--on-primary) font-statement transition-colors",
                size === "sm"
                  ? "min-w-16 min-h-9 px-3 text-sm"
                  : "min-w-24 min-h-11 px-5 text-base",
                tone === "plus2"
                  ? active
                    ? "bg-(--penalty-plus2-hover) ring-2 ring-offset-2 ring-offset-(--surface) ring-(--penalty-plus2)"
                    : "bg-(--penalty-plus2) hover:bg-(--penalty-plus2-hover)"
                  : active
                    ? "bg-(--penalty-dnf-hover) ring-2 ring-offset-2 ring-offset-(--surface) ring-(--penalty-dnf)"
                    : "bg-(--penalty-dnf) hover:bg-(--penalty-dnf-hover)",
              )}
            >
              {label}
              {active && <Check className="w-4 h-4" strokeWidth={3} aria-hidden />}
            </button>
          );
        })}
      </div>

      {hasPenalty && resultText && (
        <p className="type-time text-xs text-(--text-secondary)" aria-live="polite">
          {resultText}
        </p>
      )}
    </div>
  );
}

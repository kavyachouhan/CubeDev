"use client";

import { useState, useEffect } from "react";
import { Check, X } from "lucide-react";
import {
  formatResult,
  markPenalty,
  parseManualTime,
  resolveResult,
  truncToCentisMs,
  type AttemptFacts,
  type Penalty,
} from "@/lib/cubing/penalty";
import type { SolveEdit } from "./hooks/useTimerPageController";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { TimeValue } from "@/components/ui/TimeValue";

interface SolveEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentTime: number; // in milliseconds
  currentPenalty: Penalty;
  /** The automatic inspection penalty; kept unless the user picks OK/Waive. */
  currentInspectionPenalty?: Penalty;
  onSave: (edit: SolveEdit) => void;
}

export default function SolveEditModal({
  isOpen,
  onClose,
  currentTime,
  currentPenalty,
  currentInspectionPenalty = "none",
  onSave,
}: SolveEditModalProps) {
  const [timeInput, setTimeInput] = useState("");
  const [error, setError] = useState("");
  // The attempt being edited. rawMs is null while the input is invalid;
  // a DNF-only entry keeps the original raw time.
  const [facts, setFacts] = useState<AttemptFacts>({
    rawMs: currentTime,
    penalty: currentPenalty,
    inspectionPenalty: currentInspectionPenalty,
  });
  const [isValid, setIsValid] = useState(true);

  // Initialize state when modal opens
  useEffect(() => {
    if (isOpen) {
      setTimeInput(
        !isFinite(currentTime) || currentTime === 0 ? "DNF" : formatResult(currentTime),
      );
      setFacts({
        rawMs: isFinite(currentTime) ? truncToCentisMs(currentTime) : currentTime,
        penalty: currentPenalty,
        inspectionPenalty: currentInspectionPenalty,
      });
      setError("");
      setIsValid(true);
    }
  }, [isOpen, currentTime, currentPenalty, currentInspectionPenalty]);

  // Parse with live validation; a penalty typed into the input ("12.34+2",
  // "DNF") goes through the same markPenalty rules as the buttons.
  const handleInputChange = (value: string) => {
    setTimeInput(value);
    const parsed = parseManualTime(value);
    if (parsed.error) {
      setError(parsed.error);
      setIsValid(false);
      return;
    }
    setError("");
    setIsValid(true);
    setFacts((prev) => {
      const withTime = parsed.dnfOnly
        ? { ...prev, rawMs: currentTime }
        : { ...prev, rawMs: parsed.rawMs ?? prev.rawMs };
      return parsed.penalty !== "none"
        ? markPenalty(withTime, parsed.penalty)
        : withTime;
    });
  };

  const handleSave = () => {
    const parsed = parseManualTime(timeInput);
    if (parsed.error) {
      setError(parsed.error);
      return;
    }
    if (!parsed.dnfOnly && (parsed.rawMs === null || parsed.rawMs === 0)) {
      setError("Invalid time");
      return;
    }
    onSave({
      time: facts.rawMs,
      penalty: facts.penalty,
      inspectionPenalty: facts.inspectionPenalty ?? "none",
    });
    onClose();
  };

  // Enter saves; Escape and timer isolation are handled by Modal.
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSave();
    }
  };

  const result = resolveResult(facts);
  const inspection = facts.inspectionPenalty ?? "none";

  return (
    <Modal open={isOpen} onClose={onClose} size="md" mobile="sheet">
      <Modal.Header title="Edit Solve Time" />
      <Modal.Body className="space-y-5">
        <Field
          label="Time"
          error={error || undefined}
          hint={
            <span className="block space-y-0.5">
              <span className="block">Supported formats:</span>
              <span className="block pl-2">
                <span className="type-time">12.34</span> — seconds with decimals
              </span>
              <span className="block pl-2">
                <span className="type-time">12</span>, <span className="type-time">123</span>,{" "}
                <span className="type-time">1234</span> — auto-formats to 12.00, 1.23, 12.34
              </span>
              <span className="block pl-2">
                <span className="type-time">12.34+2</span> — with +2 penalty
              </span>
              <span className="block pl-2">
                <span className="type-time">12.34(DNF)</span> or{" "}
                <span className="type-time">DNF</span> — DNF penalty
              </span>
            </span>
          }
        >
          <Input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={timeInput}
            onChange={(e) => handleInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="e.g. 12.34 or 1:23.45"
            size="lg"
            className="type-time text-xl!"
            data-autofocus
          />
        </Field>

        {isValid && (
          <div
            aria-live="polite"
            className="rounded-(--radius-panel) border border-(--border) bg-(--surface-elevated) p-4"
          >
            <p className="type-overline mb-3">Preview</p>
            <dl className="space-y-2 text-sm font-inter">
              <div className="flex justify-between">
                <dt className="text-(--text-secondary)">Raw time</dt>
                <dd>
                  <TimeValue>{formatResult(facts.rawMs)}</TimeValue>
                </dd>
              </div>
              {inspection !== "none" && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-(--text-secondary)">Inspection penalty</dt>
                  <dd className="flex items-center gap-2">
                    <TimeValue penalty={inspection}>{inspection}</TimeValue>
                    <Button
                      variant="ghost"
                      size="sm"
                      iconLeft={<X className="w-3 h-3" />}
                      onClick={() => setFacts((prev) => markPenalty(prev, "OK"))}
                    >
                      Waive
                    </Button>
                  </dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-(--text-secondary)">Penalty</dt>
                <dd>
                  <TimeValue penalty={facts.penalty}>
                    {facts.penalty === "none" ? "None" : facts.penalty}
                  </TimeValue>
                </dd>
              </div>
              <div className="flex justify-between border-t border-(--border) pt-2">
                <dt className="font-semibold text-(--text-primary)">Final time</dt>
                <dd>
                  <TimeValue penalty={result.penalty} className="font-semibold text-base">
                    {result.display}
                  </TimeValue>
                </dd>
              </div>
            </dl>
          </div>
        )}

        <div className="space-y-1.5">
          <p className="type-label" aria-hidden>
            Penalty
          </p>
          <SegmentedControl
            aria-label="Penalty"
            value={facts.penalty}
            // OK is the explicit clean-solve choice: it also waives an
            // inspection penalty (same rule as the Mark OK shortcut).
            onChange={(penalty) =>
              setFacts((prev) =>
                markPenalty(prev, penalty === "none" ? "OK" : penalty),
              )
            }
            fullWidth
            size="lg"
            options={[
              { value: "none", label: "OK" },
              { value: "+2", label: "+2", tone: "warning" },
              { value: "DNF", label: "DNF", tone: "error" },
            ]}
          />
        </div>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          onClick={handleSave}
          disabled={!!error || !timeInput.trim()}
          iconLeft={<Check className="w-4 h-4" />}
        >
          Save Changes
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

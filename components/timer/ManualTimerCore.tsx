"use client";

import { useState, useEffect, ReactNode } from "react";
import { cx } from "@/lib/cx";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { TimeValue } from "@/components/ui/TimeValue";
import ConfettiCelebration from "./ConfettiCelebration";
import { isTypingTarget } from "@/lib/dom/is-typing-target";
import {
  formatResult,
  parseManualTime,
  resolveResult,
  type Penalty,
} from "@/lib/cubing/penalty";
import { playBeep } from "@/lib/cubing/timer-audio";
import { useInspection } from "@/lib/cubing/use-inspection";

interface ManualTimerCoreProps {
  onSolveComplete: (
    time: number,
    penalty: Penalty,
    inspectionPenalty?: Penalty
  ) => void;
  inspectionEnabled: boolean;
  children?: ReactNode;
  showCelebration?: boolean;
  celebrationType?: "single" | "ao5" | "ao12" | "ao100";
  celebrationTime?: string;
  onCelebrationComplete?: () => void;
  /** Mutes the PB sound, as in the normal timer. */
  celebrationMuted?: boolean;
  /** Replaces the default sizing; the compact layout centres and caps it. */
  className?: string;
  /** Ignore input (e.g. while the next scramble loads). */
  isDisabled?: boolean;
  /** Reports whether the user is inspecting or typing a time. */
  onStateChange?: (state: "idle" | "input" | "inspecting") => void;
}

export default function ManualTimerCore({
  onSolveComplete,
  inspectionEnabled,
  children,
  showCelebration = false,
  celebrationType = "single",
  celebrationTime = "",
  onCelebrationComplete,
  celebrationMuted,
  className,
  isDisabled = false,
  onStateChange,
}: ManualTimerCoreProps) {
  const [timeInput, setTimeInput] = useState("");
  const [penalty, setPenalty] = useState<Penalty>("none");
  const [error, setError] = useState("");
  const [parsedTime, setParsedTime] = useState<number | null>(null);
  // Penalty from the last inspection, applied to the next entered time
  const [inspectionResult, setInspectionResult] = useState<Penalty>("none");

  const inspection = useInspection({
    // 17s of inspection: the attempt is a DNF (WCA A4d2)
    onOverrun: () => {
      onSolveComplete(0, "none", "DNF");
      setInspectionResult("none");
    },
  });

  const handleStartInspection = () => {
    if (isDisabled) return;
    setInspectionResult("none");
    inspection.start();
  };

  useEffect(() => {
    onStateChange?.(
      inspection.isInspecting ? "inspecting" : timeInput ? "input" : "idle"
    );
  }, [inspection.isInspecting, timeInput, onStateChange]);

  // Stopping inspection is the start of the solve
  const handleStopInspection = () => {
    setInspectionResult(inspection.stop());
  };

  // Space starts inspection, unless typing or a dialog has focus
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || isTypingTarget(e)) return;
      e.preventDefault();
      if (inspectionEnabled && !inspection.isInspecting) {
        handleStartInspection();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inspectionEnabled, inspection.isInspecting]);

  // Handle input change
  const handleInputChange = (value: string) => {
    setTimeInput(value);
    const result = parseManualTime(value);

    if (result.error) {
      setError(result.error);
      setParsedTime(null);
    } else {
      setError("");
      if (result.dnfOnly) {
        setParsedTime(0); // Use 0 to represent DNF-only state
        setPenalty("DNF");
      } else {
        setParsedTime(result.rawMs);
        if (result.penalty !== "none") {
          setPenalty(result.penalty);
        }
      }
    }
  };

  const resetForm = () => {
    setTimeInput("");
    setPenalty("none");
    setError("");
    setParsedTime(null);
    setInspectionResult("none");
  };

  // Handle submit
  const handleSubmit = () => {
    try {
      // An inspection still running ends when the time is entered
      const inspectionPenalty = inspection.isInspecting
        ? inspection.stop()
        : inspectionResult;

      const result = parseManualTime(timeInput);

      if (result.error) {
        setError(result.error);
        return;
      }

      if (result.dnfOnly) {
        onSolveComplete(0, "DNF", inspectionPenalty);
        resetForm();
        playBeep();
        return;
      }

      if (result.rawMs === null || result.rawMs === 0) {
        setError("Invalid time");
        return;
      }

      const finalPenalty = result.penalty !== "none" ? result.penalty : penalty;
      onSolveComplete(result.rawMs, finalPenalty, inspectionPenalty);
      resetForm();
      playBeep();
    } catch (error) {
      console.error("Error submitting manual time:", error);
      setError("Failed to submit time. Please try again.");
    }
  };

  // Handle keyboard shortcuts
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      handleSubmit();
    } else if (e.key === " " || e.code === "Space") {
      // Prevent spacebar from triggering timer
      e.stopPropagation();
    } else if (e.key === "Escape") {
      e.stopPropagation();
    }
  };

  const preview =
    parsedTime === null
      ? null
      : resolveResult({
          rawMs: parsedTime,
          penalty: parsedTime === 0 ? "DNF" : penalty,
          inspectionPenalty: inspectionResult,
        });

  return (
    <div
      className={cx(
        "relative space-y-4",
        isDisabled && "opacity-50 pointer-events-none",
        className
      )}
    >
      {/* Confetti Celebration */}
      <ConfettiCelebration
        show={showCelebration}
        achievementType={celebrationType}
        timeValue={celebrationTime}
        onComplete={onCelebrationComplete}
        muted={celebrationMuted}
      />

      {/* Inspection Display */}
      {inspection.isInspecting && (
        <div className="text-center p-6 bg-(--surface-elevated) rounded-(--radius-panel) border border-(--border)">
          <div
            role="timer"
            aria-live="off"
            className={`text-6xl font-bold type-time mb-2 transition-colors ${
              inspection.remainingMs <= 3_000
                ? "text-(--error)"
                : inspection.remainingMs <= 8_000
                  ? "text-(--warning)"
                  : "text-(--success)"
            }`}
          >
            {inspection.text}
          </div>
          <p className="type-caption">
            Inspection: stop when you start solving (+2 from 15s, DNF at 17s)
          </p>
          <Button variant="danger" onClick={handleStopInspection} className="mt-4">
            Stop Inspection
          </Button>
        </div>
      )}

      {/* Manual Entry Form */}
      {!inspection.isInspecting && (
        <div className="space-y-4">
          <Field
            label="Enter Time"
            error={error || undefined}
            hint="Formats: 12.34, 1:23.45, 1234, DNF, 12.34+2"
          >
            <Input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={timeInput}
              onChange={(e) => handleInputChange(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="e.g. 12.34 or 1:23.45 or DNF"
              size="lg"
              className="type-time text-lg!"
              autoFocus
            />
          </Field>

          {preview && !error && (
            <div
              aria-live="polite"
              className="rounded-(--radius-panel) border border-(--border) bg-(--surface-elevated) p-4"
            >
              <p className="type-overline mb-3">Preview</p>
              <div className="space-y-2 text-sm font-inter">
                <div className="flex justify-between">
                  <span className="text-(--text-secondary)">Raw time</span>
                  <TimeValue>
                    {parsedTime === 0 ? "DNF" : formatResult(parsedTime ?? 0)}
                  </TimeValue>
                </div>
                {inspectionResult !== "none" && (
                  <div className="flex justify-between">
                    <span className="text-(--text-secondary)">Inspection penalty</span>
                    <TimeValue penalty={inspectionResult}>{inspectionResult}</TimeValue>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-(--text-secondary)">Penalty</span>
                  <TimeValue penalty={penalty}>
                    {penalty === "none" ? "None" : penalty}
                  </TimeValue>
                </div>
                <div className="flex justify-between border-t border-(--border) pt-2">
                  <span className="font-semibold text-(--text-primary)">Final time</span>
                  <TimeValue penalty={preview.penalty} className="font-semibold">
                    {preview.display}
                  </TimeValue>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <p className="type-label" aria-hidden>
              Penalty
            </p>
            <SegmentedControl
              aria-label="Penalty"
              value={penalty}
              onChange={setPenalty}
              fullWidth
              size="lg"
              options={[
                { value: "none", label: "OK" },
                { value: "+2", label: "+2", tone: "warning" },
                { value: "DNF", label: "DNF", tone: "error" },
              ]}
            />
          </div>

          <div className="flex flex-col-reverse sm:flex-row gap-2 sm:gap-3">
            {inspectionEnabled && (
              <Button variant="secondary" size="lg" onClick={handleStartInspection}>
                Start Inspection
              </Button>
            )}
            <Button
              size="lg"
              onClick={handleSubmit}
              disabled={!!error || !timeInput.trim()}
              iconLeft={<Plus className="w-4 h-4" />}
              className="flex-1"
            >
              Add Solve
            </Button>
          </div>

          {children}
        </div>
      )}
    </div>
  );
}

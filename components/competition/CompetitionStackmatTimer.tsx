"use client";

import { useState, useEffect, useCallback } from "react";
import { Mic, MicOff, Check, AlertCircle, RotateCcw } from "lucide-react";
import { useStackmatAudio } from "../timer/hooks/useStackmatAudio";
import { Button } from "@/components/ui/Button";
import { formatResult, type Penalty } from "@/lib/cubing/penalty";
import { playBeep } from "@/lib/cubing/timer-audio";
import { useInspection } from "@/lib/cubing/use-inspection";

interface CompetitionStackmatTimerProps {
  onSolveComplete: (
    time: number,
    penalty: Penalty,
    inspectionPenalty: Penalty
  ) => void;
  inspectionEnabled?: boolean;
  isDisabled?: boolean;
  onStateChange?: (
    state: "idle" | "inspecting" | "running" | "stopped"
  ) => void;
}

export default function CompetitionStackmatTimer({
  onSolveComplete,
  inspectionEnabled = true,
  isDisabled = false,
  onStateChange,
}: CompetitionStackmatTimerProps) {
  const {
    isConnected,
    hasPermission,
    error,
    stackmatData,
    startListening,
    stopListening,
    reset: resetStackmat,
  } = useStackmatAudio();

  const [isListening, setIsListening] = useState(false);
  // Inspection penalty fixed when the hardware timer starts (WCA A4d1)
  const [inspectionPenalty, setInspectionPenalty] = useState<Penalty>("none");
  const [showPenaltyButtons, setShowPenaltyButtons] = useState(false);
  const [lastCompletedTime, setLastCompletedTime] = useState<number | null>(
    null
  );
  const [wasRunning, setWasRunning] = useState(false);

  const inspection = useInspection({
    // 17s of inspection: the attempt is a DNF (WCA A4d2)
    onOverrun: () => {
      onSolveComplete(0, "none", "DNF");
      setInspectionPenalty("none");
      resetStackmat();
    },
  });
  const isInspecting = inspection.isInspecting;

  // Handle microphone toggle
  const handleMicToggle = async () => {
    if (isListening) {
      stopListening();
      setIsListening(false);
    } else {
      await startListening();
      setIsListening(true);
    }
  };

  // Start inspection
  const handleStartInspection = useCallback(() => {
    if (isDisabled || !isConnected) return;
    setInspectionPenalty("none");
    inspection.start();
  }, [isDisabled, isConnected, inspection]);

  // Cancel inspection without starting a solve
  const handleStopInspection = useCallback(() => {
    inspection.cancel();
  }, [inspection]);

  // Track stackmat state changes
  useEffect(() => {
    if (!isConnected) return;

    const currentState = stackmatData.state;

    // When timer starts running
    if (currentState === "running" && !wasRunning) {
      setWasRunning(true);
      // The solve starts now: fix the inspection penalty
      if (inspection.isInspecting) setInspectionPenalty(inspection.stop());
      onStateChange?.("running");
    }

    // When timer stops
    if (currentState === "stopped" && wasRunning && stackmatData.time > 0) {
      setWasRunning(false);
      setLastCompletedTime(stackmatData.time);
      setShowPenaltyButtons(true);
      onStateChange?.("stopped");
    }

    // When timer is reset
    if (stackmatData.isReset && !stackmatData.time) {
      setWasRunning(false);
      onStateChange?.("idle");
    }
  }, [
    stackmatData,
    isConnected,
    wasRunning,
    inspection,
    onStateChange,
  ]);

  // Notify parent of state changes
  useEffect(() => {
    if (isInspecting) {
      onStateChange?.("inspecting");
    } else if (!isConnected && !showPenaltyButtons) {
      onStateChange?.("idle");
    }
  }, [isInspecting, isConnected, showPenaltyButtons, onStateChange]);

  // Handle penalty selection and submit
  const handlePenaltySelect = (selectedPenalty: Penalty) => {
    if (lastCompletedTime === null) return;

    // Raw time and both penalties are kept separate; the shared result
    // logic combines them (inspection +2 and +2 is +4, DNF from either).
    onSolveComplete(lastCompletedTime, selectedPenalty, inspectionPenalty);

    // Reset for next solve
    setShowPenaltyButtons(false);
    setLastCompletedTime(null);
    setInspectionPenalty("none");
    resetStackmat();
    playBeep();
  };

  const formatTime = (ms: number) => formatResult(ms);

  // Get timer color based on state
  const getTimerColor = () => {
    if (showPenaltyButtons) return "text-(--primary)";
    if (stackmatData.state === "running") return "text-(--timer-running)";
    if (stackmatData.state === "ready") return "text-(--timer-ready)";
    if (stackmatData.state === "stopped") return "text-(--success)";
    if (isInspecting) {
      if (inspection.remainingMs <= 3_000) return "text-(--error)";
      if (inspection.remainingMs <= 8_000) return "text-(--warning)";
      return "text-(--timer-ready)";
    }
    return "text-(--text-muted)";
  };

  // Get status text
  const getStatusText = () => {
    if (!isListening) return "Microphone off";
    if (error) return error;
    if (!isConnected) return "Waiting for Stackmat signal...";

    switch (stackmatData.state) {
      case "ready":
        return "Ready - Hands on timer";
      case "running":
        return "Timer running...";
      case "stopped":
        return "Timer stopped";
      case "leftHand":
        return "Left hand on timer";
      case "rightHand":
        return "Right hand on timer";
      default:
        return "Stackmat connected";
    }
  };

  return (
    <div
      className={`timer-card relative overflow-hidden ${
        isDisabled ? "opacity-50 pointer-events-none" : ""
      }`}
    >
      {/* Connection Status */}
      <div className="flex items-center justify-between mb-4 pb-4 border-b border-(--border)">
        <div className="flex items-center gap-3">
          <button
            onClick={handleMicToggle}
            className={`p-3 rounded-(--radius-control) transition-colors ${
              isListening
                ? isConnected
                  ? "bg-(--success)/10 text-(--success) border border-(--success)/30"
                  : "bg-(--warning)/10 text-(--warning) border border-(--warning)/30"
                : "bg-(--surface-elevated) text-(--text-muted) border border-(--border)"
            }`}
            title={isListening ? "Disconnect microphone" : "Connect microphone"}
          >
            {isListening ? (
              <Mic className="w-5 h-5" />
            ) : (
              <MicOff className="w-5 h-5" />
            )}
          </button>
          <div>
            <div className="text-sm font-medium text-(--text-primary)">
              {isListening
                ? isConnected
                  ? "Stackmat Connected"
                  : "Listening..."
                : "Stackmat Timer"}
            </div>
            <div className="text-xs text-(--text-muted)">
              {getStatusText()}
            </div>
          </div>
        </div>

        {isConnected && (
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full bg-(--success) animate-pulse" />
            <span className="text-xs text-(--success)">Connected</span>
          </div>
        )}
      </div>

      {/* Inspection Display */}
      {isInspecting && (
        <div className="text-center py-6">
          <div
            className={`text-6xl font-bold font-mono mb-2 transition-colors ${getTimerColor()}`}
          >
            {inspection.text}
          </div>
          <div className="text-sm text-(--text-muted) mb-4">
            Inspection - Start timer to begin solve
          </div>
          {inspection.livePenalty !== "none" && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-(--error)/10 border border-(--error)/30">
              <AlertCircle className="w-4 h-4 text-(--error)" />
              <span className="text-sm font-medium text-(--error)">
                {inspection.livePenalty} Inspection Penalty
              </span>
            </div>
          )}
          <div className="mt-4">
            <button
              onClick={handleStopInspection}
              className="px-4 py-2 bg-(--surface-elevated) hover:bg-(--border) text-(--text-primary) rounded-(--radius-control) font-medium transition-colors border border-(--border)"
            >
              Cancel Inspection
            </button>
          </div>
        </div>
      )}

      {/* Timer Display */}
      {!isInspecting && (
        <div className="text-center py-6 sm:py-8">
          <div
            className={`font-mono timer-text font-bold tabular-nums transition-colors duration-200 ${getTimerColor()}`}
          >
            {formatTime(
              showPenaltyButtons && lastCompletedTime
                ? lastCompletedTime
                : stackmatData.time
            )}
          </div>

          {/* Penalty buttons after solve completion */}
          {showPenaltyButtons && lastCompletedTime !== null && (
            <div className="mt-6 space-y-4">
              {inspectionPenalty !== "none" && (
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-(--warning)/10 border border-(--warning)/30 mb-4">
                  <span className="text-sm font-medium text-(--warning)">
                    {inspectionPenalty} Inspection Penalty Applied
                  </span>
                </div>
              )}
              <p className="text-sm text-(--text-secondary) mb-4">
                Confirm your solve result
              </p>
              <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 justify-center">
                <Button
                  variant="success"
                  onClick={() => handlePenaltySelect("none")}
                  iconLeft={<Check className="w-4 h-4" />}
                >
                  OK
                </Button>
                <Button
                  variant="warning"
                  onClick={() => handlePenaltySelect("+2")}
                >
                  +2
                </Button>
                <Button
                  variant="danger"
                  onClick={() => handlePenaltySelect("DNF")}
                >
                  DNF
                </Button>
              </div>
            </div>
          )}

          {/* Inspection button when not solving */}
          {!showPenaltyButtons && isConnected && inspectionEnabled && (
            <div className="mt-6">
              <button
                onClick={handleStartInspection}
                className="px-6 py-3 bg-(--surface-elevated) hover:bg-(--border) text-(--text-primary) font-medium rounded-(--radius-control) transition-colors border border-(--border)"
              >
                Start Inspection
              </button>
            </div>
          )}

          {/* Instructions when not connected */}
          {!isListening && (
            <div className="mt-6 text-sm text-(--text-muted)">
              <p>Click the microphone button to connect your Stackmat timer</p>
            </div>
          )}

          {isListening && !isConnected && (
            <div className="mt-6 text-sm text-(--text-muted) space-y-2">
              <p>Plug your Stackmat timer into the microphone input</p>
              <p className="text-xs">
                Make sure your audio input is set correctly
              </p>
            </div>
          )}
        </div>
      )}

      {/* Reset button */}
      {isConnected && !showPenaltyButtons && stackmatData.time > 0 && (
        <div className="border-t border-(--border) pt-4 mt-4">
          <button
            onClick={() => {
              resetStackmat();
              inspection.cancel();
              setInspectionPenalty("none");
            }}
            className="flex items-center justify-center gap-2 w-full px-4 py-2 bg-(--surface-elevated) hover:bg-(--border) text-(--text-secondary) rounded-(--radius-control) font-medium transition-colors border border-(--border)"
          >
            <RotateCcw className="w-4 h-4" />
            Reset Display
          </button>
        </div>
      )}

      {/* Error message */}
      {error && (
        <div className="mt-4 p-3 bg-(--error)/10 border border-(--error)/30 rounded-(--radius-control)">
          <div className="flex items-center gap-2 text-sm text-(--error)">
            <AlertCircle className="w-4 h-4" />
            <span>{error}</span>
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import { useState, useEffect, useRef, ReactNode } from "react";
import { cx } from "@/lib/cx";
import { Mic, MicOff, AlertCircle, Info, Wifi } from "lucide-react";
import { useStackmatAudio } from "./hooks/useStackmatAudio";
import ConfettiCelebration from "./ConfettiCelebration";
import { isTypingTarget } from "@/lib/dom/is-typing-target";
import { formatResult, resolveResult, type Penalty } from "@/lib/cubing/penalty";
import { playBeep } from "@/lib/cubing/timer-audio";
import { useInspection } from "@/lib/cubing/use-inspection";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { CardIcon } from "@/components/ui/Card";
import { IconButton } from "@/components/ui/IconButton";

interface StackmatTimerCoreProps {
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
  /** Replaces the default sizing; the compact layout fills its grid row. */
  className?: string;
  /** Sizing for the outer wrapper, including the connection banner. */
  rootClassName?: string;
}

export default function StackmatTimerCore({
  onSolveComplete,
  inspectionEnabled,
  children,
  showCelebration = false,
  celebrationType = "single",
  celebrationTime = "",
  onCelebrationComplete,
  celebrationMuted,
  className,
  rootClassName,
}: StackmatTimerCoreProps) {
  const {
    isConnected,
    hasPermission,
    error,
    stackmatData,
    startListening,
    stopListening,
    reset,
  } = useStackmatAudio();

  const [isActive, setIsActive] = useState(false);
  const [currentPenalty, setCurrentPenalty] = useState<Penalty>("none");
  // Penalty from inspection, fixed when the hardware timer starts
  const [inspectionResult, setInspectionResult] = useState<Penalty>("none");
  const [showPenaltyButtons, setShowPenaltyButtons] = useState(false);
  const [solveStartTime, setSolveStartTime] = useState<number>(0);
  const [displayTime, setDisplayTime] = useState<number>(0);

  const lastStateRef = useRef<string>("idle");
  const solveCompletedRef = useRef<boolean>(false);

  const inspection = useInspection({
    // 17s of inspection: the attempt is a DNF (WCA A4d2)
    onOverrun: () => {
      onSolveComplete(0, "none", "DNF");
      setInspectionResult("none");
    },
  });
  const isInspecting = inspection.isInspecting;

  // Start inspection manually
  const handleStartInspection = () => {
    if (!isActive) return; // Cannot start if not active
    setInspectionResult("none");
    inspection.start();
  };

  // Abandon inspection without starting a solve
  const handleStopInspection = () => {
    inspection.cancel();
  };

  // Keyboard handler for spacebar inspection
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Only handle spacebar for starting inspection, never while typing
      if (e.code === "Space" && !e.repeat && !isTypingTarget(e)) {
        e.preventDefault();
        if (inspectionEnabled && !isInspecting && isActive) {
          handleStartInspection();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [inspectionEnabled, isInspecting, isActive]);

  // Handle Stackmat state changes
  useEffect(() => {
    if (!isConnected || !isActive) return;

    const currentState = stackmatData.state;

    // State machine for Stackmat timer
    if (lastStateRef.current === "idle" && currentState === "ready") {
      // Hands placed on timer
      if (inspectionEnabled && !isInspecting && solveStartTime === 0) {
        // Start inspection
        setInspectionResult("none");
        inspection.start();
      }
    } else if (lastStateRef.current === "ready" && currentState === "running") {
      // Timer started - only if we're not already timing
      if (solveStartTime === 0 && !solveCompletedRef.current) {
        // The solve starts now: fix the inspection penalty (+2 / DNF)
        if (isInspecting) {
          setInspectionResult(inspection.stop());
        }
        setSolveStartTime(Date.now());
        setDisplayTime(0);
        setCurrentPenalty("none");
        setShowPenaltyButtons(false);
        solveCompletedRef.current = false;
        playBeep();
      }
    } else if (currentState === "running") {
      // Update display time while running - only if we have a valid start time
      if (solveStartTime > 0 && !solveCompletedRef.current) {
        setDisplayTime(Date.now() - solveStartTime);
      }
    } else if (
      lastStateRef.current === "running" &&
      currentState === "stopped"
    ) {
      // Timer stopped - only process if we haven't already completed this solve
      if (!solveCompletedRef.current && solveStartTime > 0) {
        const finalTime = Date.now() - solveStartTime;
        // Only accept times greater than 100ms to avoid false stops
        if (finalTime > 100) {
          // Complete the solve
          setDisplayTime(finalTime);
          setShowPenaltyButtons(true);
          solveCompletedRef.current = true;
          playBeep();
        } else {
          console.warn(
            "Stackmat timer stopped too quickly, ignoring solve:",
            finalTime
          );
          // Reset to ready state
          setSolveStartTime(0);
          setDisplayTime(0);
        }
      }
    } else if (currentState === "idle" && stackmatData.isReset) {
      // Timer reset, prepare for next solve
      if (solveCompletedRef.current && displayTime > 0) {
        // Reset for next solve
        setSolveStartTime(0);
        setShowPenaltyButtons(false);
        solveCompletedRef.current = false;
      }
    }

    lastStateRef.current = currentState;
  }, [
    stackmatData,
    isConnected,
    isActive,
    inspectionEnabled,
    isInspecting,
    solveStartTime,
    displayTime,
    playBeep,
    inspection,
  ]);

  // Handle penalty button clicks
  const handlePenalty = (penalty: Penalty) => {
    try {
      setCurrentPenalty(penalty);

      // Raw time and both penalties go to the parent separately; the shared
      // result logic combines them (inspection +2 and +2 is +4).
      onSolveComplete(displayTime, penalty, inspectionResult);
      setShowPenaltyButtons(false);

      // Reset for next solve
      setTimeout(() => {
        reset();
        setSolveStartTime(0);
        setDisplayTime(0);
        setCurrentPenalty("none");
        setInspectionResult("none");
        solveCompletedRef.current = false;
      }, 500);
    } catch (error) {
      console.error("Error handling penalty:", error);
      // Still try to reset state
      setShowPenaltyButtons(false);
      setTimeout(() => {
        reset();
        setSolveStartTime(0);
        setDisplayTime(0);
        setCurrentPenalty("none");
        solveCompletedRef.current = false;
      }, 1000); // Longer delay on error
    }
  };

  // Toggle microphone
  const toggleMicrophone = async () => {
    if (isActive) {
      stopListening();
      setIsActive(false);
      inspection.cancel();
    } else {
      await startListening();
      setIsActive(true);
    }
  };

  // Display time with every penalty applied
  const result = resolveResult({
    rawMs: displayTime,
    penalty: currentPenalty,
    inspectionPenalty: inspectionResult,
  });
  const getDisplayTime = () =>
    result.isDnf ? "DNF" : formatResult(result.finalMs);

  // Get status text
  const getStatusText = () => {
    if (!isActive) {
      return "Click the microphone button to connect your Stackmat timer";
    }
    if (error) {
      return error;
    }
    if (!isConnected) {
      return "Listening for Stackmat timer...";
    }
    if (isInspecting) {
      return "Inspection time - Place hands on timer when ready";
    }
    if (stackmatData.state === "ready") {
      return "Hands detected - Release to start";
    }
    if (stackmatData.state === "running") {
      return "Solving...";
    }
    if (stackmatData.state === "stopped" && showPenaltyButtons) {
      return "Apply penalty if needed";
    }
    return "Place hands on timer to begin";
  };

  // Get timer color based on state
  const getTimerColor = () => {
    if (isInspecting) {
      if (inspection.remainingMs <= 3_000) return "text-(--timer-running)";
      if (inspection.remainingMs <= 8_000) return "text-(--warning)";
      return "text-(--timer-ready)";
    }
    if (stackmatData.state === "ready") return "text-(--timer-ready)";
    if (stackmatData.state === "running") return "text-(--timer-running)";
    if (stackmatData.state === "stopped") return "text-(--primary)";
    return "text-(--text-muted)";
  };

  return (
    <div className={cx("relative space-y-4", rootClassName)}>
      {/* Confetti Celebration */}
      <ConfettiCelebration
        show={showCelebration}
        achievementType={celebrationType}
        timeValue={celebrationTime}
        onComplete={onCelebrationComplete}
        muted={celebrationMuted}
      />

      {/* Connection Status */}
      <div className="flex items-center justify-between gap-3 p-3 bg-(--surface-elevated) rounded-(--radius-panel) border border-(--border)">
        <div className="flex items-center gap-3 min-w-0">
          <CardIcon tone={isConnected ? "success" : "neutral"}>
            {isConnected ? <Wifi /> : <AlertCircle />}
          </CardIcon>
          <div className="min-w-0" role="status">
            <p className="type-label">
              {isConnected ? "Stackmat connected" : "Stackmat disconnected"}
            </p>
            <p className="type-caption">
              {hasPermission
                ? isConnected
                  ? "Receiving timer signals"
                  : "Waiting for timer signal"
                : "Microphone permission required"}
            </p>
          </div>
        </div>
        <IconButton
          variant={isActive ? "primary" : "subtle"}
          pressed={isActive}
          aria-label={isActive ? "Stop listening to microphone" : "Listen to microphone"}
          icon={isActive ? <MicOff /> : <Mic />}
          onClick={toggleMicrophone}
        />
      </div>

      {error && <Alert tone="error">{error}</Alert>}

      {inspectionEnabled &&
        !isInspecting &&
        isActive &&
        !showPenaltyButtons && (
          <div className="flex justify-center">
            <Button variant="secondary" onClick={handleStartInspection}>
              Start Inspection (Space)
            </Button>
          </div>
        )}

      {isInspecting && (
        <div className="text-center p-4 sm:p-6 bg-(--surface-elevated) rounded-(--radius-panel) border border-(--border)">
          <div
            role="timer"
            aria-live="off"
            className={`text-5xl sm:text-6xl font-bold type-time mb-2 transition-colors ${
              inspection.remainingMs <= 3_000
                ? "text-(--error)"
                : inspection.remainingMs <= 8_000
                  ? "text-(--warning)"
                  : "text-(--success)"
            }`}
          >
            {inspection.text}
          </div>
          <p className="type-caption mb-4">
            Place hands on timer when ready (+2 from 15s, DNF at 17s)
          </p>
          <Button variant="danger" onClick={handleStopInspection}>
            Stop Inspection
          </Button>
        </div>
      )}

      {/* Timer Display */}
      {!isInspecting && (
        <div
          className={cx(
            "text-center flex flex-col justify-center",
            className ??
              "space-y-4 min-h-[280px] sm:min-h-[320px] md:min-h-[360px]",
          )}
        >
          {/* Main Timer Display */}
          <div
            className={`font-bold timer-text ${getTimerColor()} transition-all duration-300 font-mono select-none py-4`}
          >
            {getDisplayTime()}
          </div>

          {children}

          {/* Penalty Buttons */}
          {showPenaltyButtons && (
            <div className="space-y-2 max-w-md mx-auto w-full">
              <p className="type-caption">Apply penalty if needed</p>
              <div className="grid grid-cols-3 gap-2">
                <Button size="lg" onClick={() => handlePenalty("none")}>
                  OK
                </Button>
                <button
                  type="button"
                  onClick={() => handlePenalty("+2")}
                  className="btn btn-lg text-(--on-primary) bg-(--penalty-plus2) hover:bg-(--penalty-plus2-hover)"
                >
                  +2
                </button>
                <button
                  type="button"
                  onClick={() => handlePenalty("DNF")}
                  className="btn btn-lg text-(--on-primary) bg-(--penalty-dnf) hover:bg-(--penalty-dnf-hover)"
                >
                  DNF
                </button>
              </div>
            </div>
          )}

          {inspectionResult !== "none" && showPenaltyButtons && (
            <Badge
              tone={inspectionResult === "+2" ? "warning" : "danger"}
              shape="pill"
              size="md"
              className="self-center"
            >
              Inspection {inspectionResult}
            </Badge>
          )}

          {result.penalty !== "none" && !showPenaltyButtons && (
            <Badge
              tone={result.penalty === "+2" ? "warning" : "danger"}
              shape="pill"
              size="md"
              className="self-center"
            >
              {result.isDnf ? "DNF applied" : `+${result.plusTwoMs / 1000} penalty applied`}
            </Badge>
          )}

          <p role="status" className="text-sm text-(--text-secondary) font-inter select-none">
            {getStatusText()}
          </p>
        </div>
      )}

      {isActive && !error && !isInspecting && (
        <Alert tone="info" title="Using a Stackmat timer" icon={<Info />}>
          <ol className="list-decimal pl-4 space-y-0.5 text-xs sm:text-sm">
            <li>Connect your Stackmat timer to your computer&apos;s microphone input</li>
            <li>
              {inspectionEnabled
                ? "Click Start Inspection or press Space to begin inspection"
                : "Place hands on timer to prepare"}
            </li>
            <li>
              {inspectionEnabled
                ? "Place hands on timer after inspection starts"
                : "Release hands to start solving"}
            </li>
            <li>Stop timer with hands, then apply penalty if needed</li>
          </ol>
        </Alert>
      )}
    </div>
  );
}
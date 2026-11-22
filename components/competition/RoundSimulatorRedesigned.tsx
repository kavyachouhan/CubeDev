"use client";

import { useState, useEffect, useCallback } from "react";
import Image from "next/image";
import { BackLink } from "@/components/ui/PageHeader";
import { WCACompetition } from "./CompetitionBrowser";
import {
  AtmosphereSettings,
  RoundResult,
  SolveResult,
  solveFinal,
  toInspectionViolation,
} from "./CompetitionDetail";
import { SwitchRow } from "@/components/ui/Switch";
import MbldResultForm from "@/components/timer/MbldResultForm";
import { MbldCubeCounter } from "@/components/timer/ScrambleDisplay";
import { getEventOrDefault, isMultiScrambleEvent } from "@/lib/cubing/events";
import {
  bestOf,
  computeRoundResult,
  formatResult,
  formatSolveRecord,
  isDnfSolve,
  meanOfN,
  officialResultMs,
  plusTwoMs,
  type Penalty,
} from "@/lib/cubing/penalty";
import {
  generateScramble as generateEventScramble,
  generateScrambles,
  joinScrambles,
} from "@/lib/cubing/scramble";
import {
  useCompetitionWcaRulesSetting,
  useMbldCubesSetting,
} from "@/lib/cubing/timer-settings";
import CompetitionTimer from "./CompetitionTimer";
import CompetitionManualTimer from "./CompetitionManualTimer";
import CompetitionStackmatTimer from "./CompetitionStackmatTimer";
import CompetitionTimerModeSelector, {
  CompetitionTimerMode,
} from "./CompetitionTimerModeSelector";
import CompetitionScramblePanel from "./CompetitionScramblePanel";
import SolveProgressIndicator from "./SolveProgressIndicator";
import SimulationAtmospherePanel from "./SimulationAtmospherePanel";
import { useCompetitionAudio } from "./CompetitionAudioManager";

interface WCAEvent {
  id: string;
  name: string;
  icon: string;
}

interface RoundSimulatorRedesignedProps {
  competition: WCACompetition;
  event: WCAEvent;
  roundNumber: number;
  maxRounds: number;
  atmosphere: AtmosphereSettings;
  onComplete: (result: RoundResult) => void;
  onBack: () => void;
}

export default function RoundSimulatorRedesigned({
  competition,
  event,
  roundNumber,
  maxRounds,
  atmosphere,
  onComplete,
  onBack,
}: RoundSimulatorRedesignedProps) {
  // The round follows the event's WCA format: Ao5, Mo3 (6x6, 7x7, FMC),
  // Bo3 (blindfolded) or Bo1 (Multi-Blind).
  const format = getEventOrDefault(event.id).defaultFormat;
  const totalSolves = format === "ao5" ? 5 : format === "bo1" ? 1 : 3;
  const isMulti = isMultiScrambleEvent(event.id);
  const [mbldCubes, setMbldCubes] = useMbldCubesSetting();
  const [competitionWcaRules, setCompetitionWcaRules] =
    useCompetitionWcaRulesSetting();
  // A Multi-Blind attempt waiting for its solved count
  const [pendingMbld, setPendingMbld] = useState<SolveResult | null>(null);
  const [scrambleError, setScrambleError] = useState<string | null>(null);

  const [currentSolve, setCurrentSolve] = useState(0);
  const [solves, setSolves] = useState<SolveResult[]>([]);
  const [scramble, setScramble] = useState<string>("");
  const [isLoadingScramble, setIsLoadingScramble] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [timerMode, setTimerMode] = useState<CompetitionTimerMode>(() => {
    if (typeof window === "undefined") return "normal";
    try {
      const saved = localStorage.getItem("cubelab-competition-timer-mode");
      return (saved as CompetitionTimerMode) || "normal";
    } catch {
      return "normal";
    }
  });

  // Persist timer mode
  useEffect(() => {
    try {
      localStorage.setItem("cubelab-competition-timer-mode", timerMode);
    } catch {}
  }, [timerMode]);

  // Competition audio
  const { startCrowdNoise, stopCrowdNoise, playEffect } = useCompetitionAudio(
    atmosphere,
    soundEnabled
  );

  // Start crowd noise on mount
  useEffect(() => {
    if (soundEnabled && atmosphere.crowdNoise > 0) {
      startCrowdNoise();
    }
    return () => {
      stopCrowdNoise();
    };
  }, [soundEnabled, atmosphere.crowdNoise, startCrowdNoise, stopCrowdNoise]);

  // Generate scramble(s) for the event from the shared scramble layer.
  // Multi-Blind gets one scramble per cube.
  const generateScramble = useCallback(async () => {
    setIsLoadingScramble(true);
    setScrambleError(null);
    try {
      const newScramble = isMulti
        ? joinScrambles(await generateScrambles(event.id, mbldCubes))
        : await generateEventScramble(event.id);
      setScramble(newScramble);
    } catch (error) {
      console.error("Failed to generate scramble:", error);
      setScramble("");
      setScrambleError("Couldn't generate a scramble. Try again.");
    } finally {
      setIsLoadingScramble(false);
    }
  }, [event.id, isMulti, mbldCubes]);

  // Generate initial scramble on mount
  useEffect(() => {
    generateScramble();
  }, [generateScramble]);

  // Record a finished attempt; the round ends after the format's solves
  const recordSolve = useCallback(
    (solve: SolveResult) => {
      const newSolves = [...solves, solve];
      setSolves(newSolves);
      setPendingMbld(null);

      if (newSolves.length >= totalSolves) {
        const finals = newSolves.map(solveFinal);
        // Bo3 rounds rank by best single; the mean of 3 is also recorded
        // (WCA 9b3b/9b6b). Bo1 has only the single.
        const average =
          format === "ao5" || format === "mo3"
            ? computeRoundResult(finals, format)
            : format === "bo3"
              ? meanOfN(finals, 3)
              : finals[0];

        const result: RoundResult = {
          eventId: event.id,
          roundNumber,
          solves: newSolves,
          average: average ?? Infinity,
          best: bestOf(finals) ?? Infinity,
          completedAt: new Date().toISOString(),
        };

        onComplete(result);
      } else {
        setCurrentSolve(newSolves.length);
        generateScramble();
      }
    },
    [solves, totalSolves, format, event.id, roundNumber, onComplete, generateScramble]
  );

  // Raw time and both penalties stay separate until resolveResult combines
  // them, the same way as in the Timer and Challenge Rooms.
  const handleSolveComplete = useCallback(
    (time: number, penalty: Penalty, inspectionPenalty: Penalty) => {
      const solve: SolveResult = {
        time,
        scramble,
        penalty,
        inspectionViolation: toInspectionViolation(inspectionPenalty),
      };
      // Multi-Blind needs the solved count before the result is recorded,
      // unless the attempt is already a DNF.
      if (isMulti && !isDnfSolve({ penalty, inspectionPenalty })) {
        setPendingMbld(solve);
        return;
      }
      recordSolve(solve);
    },
    [scramble, isMulti, recordSolve]
  );

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6 lg:p-8">
      <div className="max-w-6xl mx-auto">
        <BackLink onClick={onBack} className="mb-3">
          Back to events
        </BackLink>

        <div className="flex items-center justify-between gap-2 mb-6">
          <div className="min-w-0 flex-1">
            <SimulationAtmospherePanel
              atmosphere={atmosphere}
              soundEnabled={soundEnabled}
              onToggleSound={() => setSoundEnabled(!soundEnabled)}
              isCompact
            />
          </div>
          <div className="shrink-0">
            <CompetitionTimerModeSelector
              timerMode={timerMode}
              onTimerModeChange={setTimerMode}
              disabled={isTimerRunning}
            />
          </div>
        </div>

        <div className="timer-card mb-6">
          <SwitchRow
            variant="plain"
            label="WCA event rules"
            description="No inspection for blindfolded events and the Multi-Blind time limit, as at a WCA competition"
            checked={competitionWcaRules}
            onChange={setCompetitionWcaRules}
            disabled={isTimerRunning || solves.length > 0}
            disabledReason="Can't change rules during a round"
          />
          {isMulti && (
            <div className="mt-3 flex items-center justify-between gap-3">
              <span className="type-label">Cubes in this attempt</span>
              <MbldCubeCounter
                cubes={mbldCubes}
                onCubesChange={setMbldCubes}
              />
            </div>
          )}
        </div>

        {/* Competition/Event Header */}
        <div className="timer-card mb-6">
          <div className="flex items-center gap-4">
            <Image
              src={event.icon}
              alt={event.name}
              width={32}
              height={32}
              className="invert opacity-80"
            />
            <div className="flex-1 min-w-0">
              <h2 className="type-card-title truncate">{event.name}</h2>
              <p className="type-caption">
                <span>
                  Round {roundNumber} of {maxRounds}
                </span>
                <span aria-hidden className="hidden sm:inline">
                  {" • "}
                </span>
                <span className="block sm:inline wrap-break-word">
                  {competition.name}
                </span>
              </p>
            </div>
          </div>
        </div>

        {/* Main Content - Two Column Layout on Desktop */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column - Scramble and Progress */}
          <div className="lg:col-span-5 space-y-6">
            {/* Scramble Panel */}
            <CompetitionScramblePanel
              scramble={scramble}
              eventId={event.id}
              solveNumber={currentSolve + 1}
              totalSolves={totalSolves}
              isLoading={isLoadingScramble}
            />
            {scrambleError && (
              <p role="alert" className="text-sm text-(--error)">
                {scrambleError}{" "}
                <button type="button" className="underline" onClick={generateScramble}>
                  Retry
                </button>
              </p>
            )}

            {/* Solve Progress - Hidden on mobile, shown on desktop */}
            <div className="hidden lg:block">
              <div className="timer-card">
                <h3 className="text-sm font-medium text-(--text-primary) mb-4">
                  Round Progress
                </h3>
                <SolveProgressIndicator
                  currentSolve={currentSolve}
                  totalSolves={totalSolves}
                  solves={solves}
                  size="md"
                  variant="status"
                />
              </div>
            </div>

            {/* Atmosphere Details - Hidden on mobile */}
            <div className="hidden lg:block">
              <SimulationAtmospherePanel
                atmosphere={atmosphere}
                soundEnabled={soundEnabled}
                onToggleSound={() => setSoundEnabled(!soundEnabled)}
              />
            </div>
          </div>

          {/* Right Column - Timer */}
          <div className="lg:col-span-7 space-y-6">
            {/* Solve Progress - Mobile only */}
            <div className="lg:hidden">
              <SolveProgressIndicator
                currentSolve={currentSolve}
                totalSolves={totalSolves}
                solves={solves}
                size="sm"
                variant="dots"
              />
            </div>

            {/* Multi-Blind result entry after the attempt */}
            {pendingMbld && (
              <div className="timer-card">
                <MbldResultForm
                  attempted={mbldCubes}
                  timeMs={pendingMbld.time + plusTwoMs({
                    penalty: pendingMbld.penalty,
                    inspectionPenalty: pendingMbld.inspectionViolation,
                  })}
                  onSubmit={(solved) =>
                    recordSolve({
                      ...pendingMbld,
                      mbld: { solved, attempted: mbldCubes },
                    })
                  }
                />
              </div>
            )}

            {/* Timer - Render based on selected mode */}
            {timerMode === "normal" ? (
              <CompetitionTimer
                event={event.id}
                mbldCubes={mbldCubes}
                onSolveComplete={handleSolveComplete}
                timerDelay={atmosphere.timerDelay}
                soundEnabled={soundEnabled}
                isDisabled={isLoadingScramble || !!pendingMbld || !scramble}
                onStateChange={(state) => {
                  setIsTimerRunning(state === "running");
                  // Play applause effect when solve completes
                  if (state === "stopped" && atmosphere.crowdNoise > 30) {
                    playEffect("applause");
                  }
                }}
              />
            ) : timerMode === "manual" ? (
              <CompetitionManualTimer
                onSolveComplete={handleSolveComplete}
                inspectionEnabled={
                  !(competitionWcaRules && !getEventOrDefault(event.id).wcaRules.inspection)
                }
                isDisabled={isLoadingScramble || !!pendingMbld || !scramble}
                onStateChange={(state) => {
                  setIsTimerRunning(
                    state === "input" || state === "inspecting"
                  );
                  // Play applause effect when solve completes
                  if (
                    state === "idle" &&
                    solves.length > 0 &&
                    atmosphere.crowdNoise > 30
                  ) {
                    playEffect("applause");
                  }
                }}
              />
            ) : (
              <CompetitionStackmatTimer
                onSolveComplete={handleSolveComplete}
                inspectionEnabled={
                  !(competitionWcaRules && !getEventOrDefault(event.id).wcaRules.inspection)
                }
                isDisabled={isLoadingScramble || !!pendingMbld || !scramble}
                onStateChange={(state) => {
                  setIsTimerRunning(
                    state === "running" || state === "inspecting"
                  );
                  // Play applause effect when solve completes
                  if (state === "stopped" && atmosphere.crowdNoise > 30) {
                    playEffect("applause");
                  }
                }}
              />
            )}

            {/* Completed Solves Summary */}
            {solves.length > 0 && (
              <div className="timer-card">
                <h3 className="text-sm font-medium text-(--text-primary) mb-4">
                  Completed Solves
                </h3>
                <div className="grid grid-cols-5 gap-2">
                  {solves.map((solve, idx) => {
                    const penalties = {
                      penalty: solve.penalty,
                      inspectionPenalty: solve.inspectionViolation,
                    };
                    const displayTime = formatSolveRecord({
                      ...penalties,
                      time: solve.time,
                      finalTime: solveFinal(solve),
                      mbld: solve.mbld,
                    });
                    const cardStyle = isDnfSolve(penalties)
                      ? "bg-(--error)/10 text-(--error)"
                      : plusTwoMs(penalties) > 0
                        ? "bg-(--warning)/10 text-(--warning)"
                        : "bg-(--surface-elevated) text-(--text-primary)";

                    return (
                      <div
                        key={idx}
                        className={`text-center p-2 sm:p-3 rounded-(--radius-control) ${cardStyle}`}
                      >
                        <div className="text-xs text-(--text-muted) mb-0.5">
                          #{idx + 1}
                        </div>
                        <div className="font-mono font-medium text-sm">
                          {displayTime}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Current Average */}
                {solves.length >= 3 && (
                  <div className="mt-4 pt-4 border-t border-(--border)">
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-(--text-muted)">
                        Current Avg ({solves.length}/{totalSolves})
                      </span>
                      <span className="font-mono font-medium text-(--text-primary)">
                        {calculateCurrentAverage(solves)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// Helper function to calculate current average
// Running mean of the non-DNF solves so far (the round result itself uses
// the WCA format once every solve is in)
function calculateCurrentAverage(solves: SolveResult[]): string {
  if (solves.length < 3) return "--";
  const valid = solves.map(solveFinal).filter((t) => isFinite(t));
  if (valid.length === 0) return "DNF";
  const mean = valid.reduce((a, b) => a + b, 0) / valid.length;
  return formatResult(officialResultMs(mean, { average: true }), { average: true });
}

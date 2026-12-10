"use client";

import { useState, useEffect, useMemo } from "react";
import {
  Settings,
  BarChart3,
  Trash2,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { useUser } from "@/components/UserProvider";
import { wcaSignInHref } from "@/lib/wca-config";
import { Button, ButtonLink } from "@/components/ui/Button";
import { SwitchRow } from "@/components/ui/Switch";
import { TimeValue } from "@/components/ui/TimeValue";
import {
  averageOfN,
  effectivePenalty,
  formatResult,
  formatSolveRecord,
  markPenalty,
  solveFinalTime,
  type Penalty,
} from "@/lib/cubing/penalty";
import { resolveTimerConfig, timerStatusText } from "@/lib/cubing/timer-presets";
import { useHoldDelaySetting } from "@/lib/cubing/timer-settings";
import { useCubeTimer } from "@/lib/cubing/use-cube-timer";

interface TimerRecord {
  id: string;
  time: number;
  timestamp: Date;
  scramble: string;
  penalty: Penalty;
  inspectionPenalty?: Penalty;
  finalTime: number;
}

const HISTORY_KEY = "cubedev-timer-history";

export default function TimerHero() {
  const { user } = useUser();
  const [history, setHistory] = useState<TimerRecord[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showStats, setShowStats] = useState(true);
  const [inspectionEnabled, setInspectionEnabled] = useState(true);
  const [lastSolveId, setLastSolveId] = useState<string | null>(null);
  const [showPenaltyButtons, setShowPenaltyButtons] = useState(false);
  const [holdMs] = useHoldDelaySetting();

  const handleWCASignIn = () => {
    window.location.href = wcaSignInHref();
  };

  const persist = (records: TimerRecord[]) => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(records));
    } catch {}
  };

  // Save a finished attempt to history
  const saveTime = (timeMs: number, inspectionPenalty: Penalty) => {
    const record: TimerRecord = {
      id: Date.now().toString(),
      time: timeMs,
      timestamp: new Date(),
      scramble: "R U R' U' F R F'",
      penalty: "none",
      inspectionPenalty,
      finalTime: solveFinalTime({ time: timeMs, penalty: "none", inspectionPenalty }),
    };

    setHistory((prev) => {
      const newHistory = [record, ...prev].slice(0, 50);
      persist(newHistory);
      return newHistory;
    });
    setLastSolveId(record.id);
    setShowPenaltyButtons(true);
  };

  // The same timer engine and Timer rules as the Cube Lab timer
  const config = useMemo(
    () => resolveTimerConfig("timer", "333", { holdMs, inspectionEnabled }),
    [holdMs, inspectionEnabled]
  );
  const timer = useCubeTimer({
    config,
    blockKeys: () => showSettings,
    onStart: () => setShowPenaltyButtons(false),
    onStop: (result) => saveTime(result.rawMs, result.inspectionPenalty),
  });

  // Apply a penalty to the last solve with the shared penalty rules
  const applyPenalty = (penalty: "+2" | "DNF") => {
    if (!lastSolveId) return;

    const newHistory = history.map((record) => {
      if (record.id !== lastSolveId) return record;
      const facts = markPenalty(
        {
          rawMs: record.time,
          penalty: record.penalty,
          inspectionPenalty: record.inspectionPenalty ?? "none",
        },
        penalty
      );
      return {
        ...record,
        penalty: facts.penalty,
        finalTime: solveFinalTime({ ...record, penalty: facts.penalty }),
      };
    });

    setHistory(newHistory);
    persist(newHistory);
    setShowPenaltyButtons(false);
  };

  // Load history from localStorage on mount. finalTime is recomputed from
  // the raw facts: JSON turns a DNF's Infinity into null.
  useEffect(() => {
    const saved = localStorage.getItem(HISTORY_KEY);
    if (saved) {
      try {
        const parsedHistory = JSON.parse(saved).map((record: TimerRecord) => ({
          ...record,
          timestamp: new Date(record.timestamp),
          finalTime: solveFinalTime(record),
        }));
        setHistory(parsedHistory);
      } catch (e) {
        console.error("Failed to load timer history:", e);
      }
    }
  }, []);

  const getTimerColor = () => {
    if (timer.inspecting && timer.phase === "inspection") {
      if (timer.inspectionRemainingMs <= 3_000) return "text-(--timer-running)";
      if (timer.inspectionRemainingMs <= 8_000) return "text-(--timer-inspection)";
      return "text-(--timer-ready)";
    }
    switch (timer.phase) {
      case "holding":
        return "text-(--timer-inspection)";
      case "ready":
        return "text-(--timer-ready)";
      case "running":
        return "text-(--timer-running)";
      case "stopped":
        return "text-(--primary)";
      default:
        return "text-(--text-muted)";
    }
  };

  const lastRecord = history.find((r) => r.id === lastSolveId);
  const shownTime =
    timer.phase === "stopped" && lastRecord
      ? formatSolveRecord(lastRecord)
      : formatResult(timer.displayMs);

  // Calculate stats (history is newest first)
  const finals = history.map((r) => r.finalTime);
  const validTimes = finals.filter((t) => isFinite(t));
  const bestTime = validTimes.length > 0 ? Math.min(...validTimes) : null;
  const ao5 = averageOfN([...finals].slice(0, 5).reverse(), 5);

  return (
    <section className="min-h-screen bg-(--background) flex items-center">
      <div className="container-responsive">
        <div className="grid lg:grid-cols-2 gap-12 lg:gap-16 items-center">
          {/* Left side - Headings */}
          <div className="space-y-6 lg:space-y-8">
            {/* Beta Badge */}
            <div className="inline-flex items-center px-3 py-1 bg-(--warning)/10 border border-(--warning)/20 rounded-full mt-8 md:mt-0">
              <span className="text-sm font-medium text-(--warning) font-inter">
                Beta Version
              </span>
            </div>

            <div className="space-y-4">
              <h1 className="text-5xl md:text-6xl lg:text-7xl font-bold text-(--text-primary) leading-tight font-statement">
                Master your <span className="text-(--primary)">cube.</span>
              </h1>
              <p className="text-xl md:text-2xl text-(--text-secondary) max-w-lg font-inter">
                Advanced timer with phase analysis, comprehensive statistics,
                challenge rooms, and WCA integration.
              </p>
            </div>

            <div className="flex justify-center sm:justify-start">
              {user ? (
                <ButtonLink href="/cube-lab/timer" size="lg">
                  Go to timer
                </ButtonLink>
              ) : (
                <Button
                  size="lg"
                  onClick={handleWCASignIn}
                  iconLeft={
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src="/wca_logo.png" alt="" className="w-5 h-5" />
                  }
                >
                  Sign in with WCA
                </Button>
              )}
            </div>
          </div>

          {/* Right side - Timer Card */}
          <div className="flex justify-center lg:justify-end">
            <div className="w-full max-w-xl">
              <div className="timer-card">
                {/* Timer Header */}
                <div className="flex items-center justify-between mb-6">
                  <h3 className="text-xl font-semibold text-(--text-primary) font-statement">
                    CubeDev Timer
                  </h3>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setShowSettings(!showSettings)}
                      aria-label="Timer settings"
                      aria-expanded={showSettings}
                      className="p-2 text-(--text-secondary) hover:text-(--primary) transition-colors"
                    >
                      <Settings className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setShowStats(!showStats)}
                      aria-label={showStats ? "Hide stats" : "Show stats"}
                      aria-pressed={showStats}
                      className="p-2 text-(--text-secondary) hover:text-(--primary) transition-colors"
                    >
                      <BarChart3 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Settings Panel */}
                {showSettings && (
                  <div className="mb-6 p-4 bg-(--surface-elevated) rounded-(--radius-control) border border-(--border)">
                    <div className="space-y-3">
                      <SwitchRow
                        variant="plain"
                        label="Inspection"
                        checked={inspectionEnabled}
                        onChange={setInspectionEnabled}
                      />
                    </div>
                  </div>
                )}

                {/* Timer Display */}
                <div
                  className="text-center space-y-6 cursor-pointer select-none"
                  {...timer.pointerHandlers}
                  style={{ touchAction: "none" }}
                >
                  {timer.inspecting && (
                    <div className="text-sm font-semibold text-(--text-secondary) uppercase tracking-wider font-statement">
                      Inspection
                    </div>
                  )}

                  <div
                    className={`font-bold timer-text ${getTimerColor()} transition-all duration-300 font-mono`}
                  >
                    {timer.inspecting ? timer.inspectionText : shownTime}
                  </div>

                  <div className="text-sm text-(--text-secondary) font-inter">
                    {timerStatusText(timer.phase, {
                      inspection: config.inspection !== null,
                      inspecting: timer.inspecting,
                    })}
                  </div>
                </div>

                {/* Penalty Buttons */}
                {timer.phase === "stopped" && lastSolveId && showPenaltyButtons && (
                  <div className="mt-6 flex justify-center gap-3">
                    <Button
                      variant="warning"
                      onClick={() => applyPenalty("+2")}
                    >
                      +2
                    </Button>
                    <Button variant="danger" onClick={() => applyPenalty("DNF")}>
                      DNF
                    </Button>
                  </div>
                )}

                {/* Stats */}
                {showStats && (
                  <div className="mt-6 grid grid-cols-3 gap-4 p-4 bg-(--surface-elevated) rounded-(--radius-control) border border-(--border)">
                    <div className="text-center">
                      <div className="text-sm text-(--text-muted) uppercase tracking-wide font-inter">
                        Best
                      </div>
                      <div className="text-xl font-bold text-(--primary) font-mono">
                        {bestTime ? formatResult(bestTime) : "-"}
                      </div>
                    </div>
                    <div className="text-center">
                      <div className="text-base text-(--text-muted) uppercase tracking-wide font-inter">
                        AO5
                      </div>
                      <div className="text-xl font-bold text-(--primary) font-mono">
                        {ao5 !== null ? formatResult(ao5, { average: true }) : "-"}
                      </div>
                    </div>
                    <div className="text-center">
                      <div className="text-base text-(--text-muted) uppercase tracking-wide font-inter">
                        Solves
                      </div>
                      <div className="text-xl font-bold text-(--primary) font-mono">
                        {history.length}
                      </div>
                    </div>
                  </div>
                )}

                {/* History */}
                <div className="mt-6">
                  <div className="flex items-center justify-between mb-3">
                    <button
                      onClick={() => setShowHistory(!showHistory)}
                      className="text-sm font-semibold text-(--text-secondary) hover:text-(--primary) transition-colors font-inter flex items-center gap-2"
                    >
                      Recent Times
                      {showHistory ? (
                        <ChevronDown className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
                      )}
                    </button>
                    {history.length > 0 && (
                      <button
                        onClick={() => {
                          setHistory([]);
                          localStorage.removeItem(HISTORY_KEY);
                        }}
                        aria-label="Clear recent times"
                        className="p-1 text-(--text-muted) hover:text-(--error) transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {showHistory && (
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {history.slice(0, 10).map((record, index) => (
                        <div
                          key={record.id}
                          className="flex justify-between items-center py-2 px-3 bg-(--surface-elevated) rounded border border-(--border)"
                        >
                          <span className="text-sm text-(--text-muted) font-inter">
                            #{index + 1}
                          </span>
                          <TimeValue penalty={effectivePenalty(record)}>
                            {formatSolveRecord(record)}
                          </TimeValue>
                          <span className="text-xs text-(--text-muted) font-inter">
                            {record.timestamp.toLocaleTimeString()}
                          </span>
                        </div>
                      ))}
                      {history.length === 0 && (
                        <div className="text-center py-4 text-(--text-muted) font-inter">
                          No solves yet
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
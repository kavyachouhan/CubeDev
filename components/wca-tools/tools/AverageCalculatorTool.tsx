"use client";

import { useId, useMemo, useState } from "react";
import { AlertCircle, RotateCcw } from "lucide-react";
import { Alert, Badge, Button, Card, CardHeader, Field, Input, SegmentedControl, StatTile } from "@/components/ui";
import {
  FORMAT_ATTEMPTS,
  computeRoundResult,
  cutoffStatus,
  isMeanFormat,
  parseAttempt,
  parseTarget,
  possibleRange,
  requiredForTarget,
} from "@/lib/wca-tools/average";
import type { ResultUnit, RoundFormat } from "@/lib/wca-tools/average";
import { cx } from "@/lib/cx";
import { formatCentiseconds } from "@/lib/wca-tools/result-format";
import { ToolFilter } from "../ToolFilter";

const FORMAT_LABEL: Record<RoundFormat, string> = {
  ao5: "Ao5",
  mo3: "Mo3",
  bo3: "Bo3",
  bo2: "Bo2",
  bo1: "Bo1",
};

const RESULT_LABEL: Record<RoundFormat, string> = {
  ao5: "Average",
  mo3: "Mean",
  bo3: "Best",
  bo2: "Best",
  bo1: "Best",
};

const FORMATS_BY_UNIT: Record<ResultUnit, RoundFormat[]> = {
  time: ["ao5", "mo3", "bo3", "bo2", "bo1"],
  moves: ["mo3", "bo3", "bo2", "bo1"],
};

const MAX_ATTEMPTS = 5;

/** Column span of attempt `i` in the 6-column phone grid. */
function mobileSpan(count: number, i: number): string {
  if (count === 1) return "col-span-6";
  if (count === 2) return "col-span-3";
  if (count === 5 && i >= 3) return "col-span-3";
  return "col-span-2";
}
const empty = () => Array<string>(MAX_ATTEMPTS).fill("");

/** Formats an attempt (`round` false) or a round result. */
function formatValue(value: number, unit: ResultUnit, format: RoundFormat, round: boolean): string {
  if (!Number.isFinite(value)) return "DNF";
  if (unit === "time") return formatCentiseconds(value);
  if (round && isMeanFormat(format)) return (value / 100).toFixed(2);
  return String(value);
}

export default function AverageCalculatorTool() {
  const [unit, setUnit] = useState<ResultUnit>("time");
  const [format, setFormat] = useState<RoundFormat>("ao5");
  const [entries, setEntries] = useState<string[]>(empty);
  const [target, setTarget] = useState("");
  const [cutoff, setCutoff] = useState("");
  const [cutoffAttempts, setCutoffAttempts] = useState<"1" | "2">("2");
  const cutoffId = useId();

  const count = FORMAT_ATTEMPTS[format];
  const hasCutoff = isMeanFormat(format);

  const changeUnit = (next: ResultUnit) => {
    setUnit(next);
    if (!FORMATS_BY_UNIT[next].includes(format)) setFormat(FORMATS_BY_UNIT[next][0]);
    setEntries(empty());
    setTarget("");
    setCutoff("");
  };

  const reset = () => {
    setEntries(empty());
    setTarget("");
    setCutoff("");
  };

  const parsed = useMemo(
    () => entries.slice(0, count).map((entry) => parseAttempt(entry, unit)),
    [entries, count, unit],
  );
  const attempts = parsed.map((p) => (p.ok ? p.value : null));
  const errors = parsed.flatMap((p, i) => (p.ok ? [] : [{ attempt: i + 1, error: p.error }]));
  const done = attempts.filter((a): a is number => a !== null);

  const parsedTarget = parseTarget(target, unit, format);
  const targetValue = parsedTarget.ok ? parsedTarget.value : null;
  // A cutoff is a single-attempt result, so parse it as a "best of" target.
  const parsedCutoff = parseTarget(cutoff, unit, "bo1");
  const cutoffValue = parsedCutoff.ok ? parsedCutoff.value : null;
  const cutoffWindow = Number(cutoffAttempts);

  const summary = useMemo(() => {
    if (errors.length > 0) return null;
    return {
      result: done.length === count ? computeRoundResult(format, done, unit) : null,
      range: possibleRange(format, done, unit),
      requirement:
        targetValue !== null ? requiredForTarget(format, done, targetValue, { unit, strict: true }) : null,
      currentBest: done.length > 0 ? Math.min(...done) : null,
    };
  }, [errors.length, done, count, format, unit, targetValue]);

  const cutoffState =
    hasCutoff && cutoffValue !== null && errors.length === 0
      ? cutoffStatus(attempts, cutoffValue, cutoffWindow)
      : null;

  const fmtRound = (v: number) => formatValue(v, unit, format, true);
  const fmtAttempt = (v: number) => formatValue(v, unit, format, false);
  const nextAttempt = done.length + 1;

  return (
    <>
      <Card as="section" variant="static" aria-label="Round">
        <CardHeader
          as="h2"
          title="Round"
          description={unit === "time" ? "12.34, 1:02.50, +2, DNF or DNS" : "Moves, DNF or DNS"}
          actions={
            <Button size="sm" variant="ghost" iconLeft={<RotateCcw className="w-4 h-4" />} onClick={reset} aria-label="Clear">
              <span className="hidden sm:inline">Clear</span>
            </Button>
          }
        />
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <SegmentedControl
            aria-label="Result type"
            size="sm"
            value={unit}
            onChange={changeUnit}
            fullWidth="mobile"
            options={[
              { value: "time", label: "Timed" },
              { value: "moves", label: "Fewest Moves" },
            ]}
          />
          <ToolFilter
            label="Format"
            value={format}
            onChange={setFormat}
            options={FORMATS_BY_UNIT[unit].map((f) => ({ value: f, label: FORMAT_LABEL[f] }))}
          />
        </div>

        {/* Phones: a 6-column grid so every row is filled evenly (Ao5 = 3 + 2,
            the second row wider). From sm: up to 5 equal columns. */}
        <div className="grid grid-cols-6 gap-2 sm:grid-cols-5">
          {Array.from({ length: count }, (_, i) => (
            <Input
              key={i}
              value={entries[i]}
              onChange={(e) => setEntries((prev) => prev.map((v, j) => (j === i ? e.target.value : v)))}
              aria-label={`Attempt ${i + 1}`}
              aria-invalid={parsed[i] && !parsed[i].ok ? true : undefined}
              leading={<span className="type-caption font-mono">{i + 1}</span>}
              placeholder={unit === "time" ? "0.00" : "0"}
              inputMode={unit === "moves" ? "numeric" : "decimal"}
              autoComplete="off"
              spellCheck={false}
              className={cx("min-w-0 font-mono tabular-nums sm:col-span-1", mobileSpan(count, i))}
            />
          ))}
        </div>
        {errors.length > 0 && (
          <ul className="mt-2 space-y-1" role="alert">
            {errors.map(({ attempt, error }) => (
              <li key={attempt} className="flex items-start gap-1.5 text-xs text-(--error) font-inter">
                <AlertCircle className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden />
                Attempt {attempt}: {error}
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4 pt-4 border-t border-(--border) grid gap-3 sm:grid-cols-2">
          <Field
            label={`Target ${RESULT_LABEL[format].toLowerCase()} (optional)`}
            error={parsedTarget.ok ? undefined : parsedTarget.error}
          >
            <Input
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder={unit === "time" ? "Under, e.g. 10.00" : isMeanFormat(format) ? "Under, e.g. 30.00" : "Under, e.g. 30"}
              inputMode="decimal"
              autoComplete="off"
              className="font-mono"
            />
          </Field>
          {hasCutoff && (
            <div className="space-y-1.5">
              <label htmlFor={cutoffId} className="type-label block">
                Cutoff (optional)
              </label>
              <div className="flex gap-2">
                <Input
                  id={cutoffId}
                  value={cutoff}
                  onChange={(e) => setCutoff(e.target.value)}
                  placeholder={unit === "time" ? "e.g. 1:00.00" : "e.g. 40"}
                  inputMode="decimal"
                  autoComplete="off"
                  aria-invalid={parsedCutoff.ok ? undefined : true}
                  className="flex-1 min-w-0 font-mono"
                />
                <SegmentedControl
                  aria-label="Cutoff attempts"
                  size="sm"
                  value={cutoffAttempts}
                  onChange={setCutoffAttempts}
                  options={[
                    { value: "1", label: "1 att." },
                    { value: "2", label: "2 att." },
                  ]}
                  className="shrink-0"
                />
              </div>
              {!parsedCutoff.ok && (
                <p role="alert" className="flex items-start gap-1.5 text-xs text-(--error) font-inter">
                  <AlertCircle className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden />
                  {parsedCutoff.error}
                </p>
              )}
            </div>
          )}
        </div>
      </Card>

      <Card as="section" variant="static" aria-label="Result" aria-live="polite">
        <CardHeader as="h2" title="Result" />
        {!summary ? (
          <p className="type-body">Fix the attempts above to see your result.</p>
        ) : done.length === 0 ? (
          <p className="type-body">Enter your first attempt.</p>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3">
              {summary.result !== null ? (
                <StatTile
                  label={RESULT_LABEL[format]}
                  value={fmtRound(summary.result)}
                  tone={Number.isFinite(summary.result) ? "primary" : "error"}
                  size="sm"
                  mobileLayout="row"
                />
              ) : (
                <>
                  <StatTile label="Attempts" value={`${done.length} / ${count}`} size="sm" mobileLayout="row" />
                  {summary.currentBest !== null && (
                    <StatTile label="Best so far" value={fmtAttempt(summary.currentBest)} size="sm" mobileLayout="row" />
                  )}
                </>
              )}
              {format === "ao5" && summary.range && (
                <>
                  <StatTile label="Best possible" value={fmtRound(summary.range.best)} tone="success" size="sm" mobileLayout="row" />
                  <StatTile
                    label="Worst possible"
                    value={fmtRound(summary.range.worst)}
                    tone={Number.isFinite(summary.range.worst) ? "warning" : "error"}
                    size="sm"
                    mobileLayout="row"
                  />
                </>
              )}
            </div>

            {summary.requirement && targetValue !== null && (
              <Alert
                tone={
                  summary.requirement.kind === "impossible"
                    ? "error"
                    : summary.requirement.kind === "guaranteed"
                      ? "success"
                      : "info"
                }
              >
                {summary.requirement.kind === "guaranteed" &&
                  `Under ${fmtRound(targetValue)} whatever happens on attempt ${nextAttempt}.`}
                {summary.requirement.kind === "impossible" &&
                  `Under ${fmtRound(targetValue)} is out of reach this round.`}
                {summary.requirement.kind === "max" &&
                  (unit === "time"
                    ? `You need ${fmtAttempt(summary.requirement.value)} or faster on attempt ${nextAttempt}.`
                    : `You need ${summary.requirement.value} moves or fewer on attempt ${nextAttempt}.`)}
              </Alert>
            )}

            {targetValue !== null && summary.result !== null && (
              <Alert tone={summary.result < targetValue ? "success" : "error"}>
                {summary.result < targetValue
                  ? `Under the ${fmtRound(targetValue)} target.`
                  : `Missed the ${fmtRound(targetValue)} target${
                      Number.isFinite(summary.result)
                        ? ` by ${fmtRound(summary.result - targetValue)}`
                        : ""
                    }.`}
              </Alert>
            )}
            {targetValue !== null && !summary.requirement && summary.result === null && (
              <p className="type-caption">The target check appears when one attempt is left.</p>
            )}

            {cutoffState && cutoffValue !== null && (
              <div className="flex flex-wrap items-center gap-2 type-body">
                <span>Cutoff {fmtAttempt(cutoffValue)}:</span>
                {cutoffState === "met" && <Badge tone="success">Made</Badge>}
                {cutoffState === "missed" && <Badge tone="danger">Missed</Badge>}
                {cutoffState === "pending" && <Badge tone="neutral">Not yet</Badge>}
              </div>
            )}
          </div>
        )}
      </Card>
    </>
  );
}

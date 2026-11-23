"use client";

import { useMemo, useState } from "react";
import { History } from "lucide-react";
import { Badge, Button, Card, EmptyState, StatTile } from "@/components/ui";
import { readWcaIdParam, useToolSearchParams } from "@/lib/hooks/useToolSearchParams";
import { useWcaToolQuery } from "@/lib/hooks/useWcaToolQuery";
import { wcaToolsClient } from "@/lib/wca-tools/client";
import { csvFileName, toCsv } from "@/lib/wca-tools/csv";
import { eventName } from "@/lib/wca-tools/events";
import { calculateRecordStreak } from "@/lib/wca-tools/record-streak";
import type { StreakCompetition, StreakRecord, StreakRun } from "@/lib/wca-tools/record-streak";
import { formatWcaValue } from "@/lib/wca-tools/result-format";
import { formatDisplayDate } from "@/lib/wca-tools/wca-age";
import { ResultHeader } from "../ResultHeader";
import { ResultsList } from "../ResultsList";
import type { ResultsColumn } from "../ResultsList";
import { ToolError, ToolLoading } from "../ToolStatus";
import { WcaIdForm } from "../WcaIdForm";

const PAGE = 20;

function recordLabel(record: StreakRecord): string {
  return `${eventName(record.eventId)} ${record.type === "single" ? "single" : "average"}`;
}

function RecordBadges({ records }: { records: StreakRecord[] }) {
  if (records.length === 0) return <span className="type-caption">No records</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {records.map((r) => (
        <Badge
          key={`${r.eventId}-${r.type}`}
          tone={r.tied ? "neutral" : "success"}
          title={formatWcaValue(r.value, r.eventId, r.type)}
        >
          {recordLabel(r)}
          {r.tied && " (tied)"}
        </Badge>
      ))}
    </span>
  );
}

const COLUMNS: ResultsColumn<StreakCompetition>[] = [
  {
    key: "date",
    header: "Date",
    mobile: "hidden",
    className: "whitespace-nowrap",
    render: (row) => formatDisplayDate(row.competition.startDate),
  },
  {
    key: "competition",
    header: "Competition",
    mobile: "title",
    render: (row) => (
      <span className="block max-w-64 truncate text-(--text-primary)" title={row.competition.name}>
        {row.competition.name}
      </span>
    ),
    renderMobile: (row) => (
      <>
        <span className="block truncate type-label text-(--text-primary)">{row.competition.name}</span>
        <span className="block type-caption">{formatDisplayDate(row.competition.startDate)}</span>
      </>
    ),
  },
  { key: "records", header: "Records set or tied", mobile: "wide", render: (row) => <RecordBadges records={row.records} /> },
  {
    key: "streak",
    header: "Streak",
    align: "right",
    mobile: "value",
    className: "font-mono tabular-nums",
    render: (row) => (
      <span className={row.isRecordCompetition ? "text-(--text-primary)" : "text-(--text-muted)"}>
        {row.streakAfter}
      </span>
    ),
  },
];

export default function RecordStreakTool() {
  const params = useToolSearchParams();
  const wcaId = readWcaIdParam(params.get("id"));
  const [shown, setShown] = useState(PAGE);

  const query = useWcaToolQuery(wcaId, async (signal) => {
    const [person, competitions, results] = await Promise.all([
      wcaToolsClient.person(wcaId as string, signal),
      wcaToolsClient.competitions(wcaId as string, signal),
      wcaToolsClient.results(wcaId as string, signal),
    ]);
    return { person, competitions, results };
  });

  const streak = useMemo(
    () => (query.data ? calculateRecordStreak(query.data.competitions, query.data.results) : null),
    [query.data],
  );
  const names = useMemo(
    () => new Map(query.data?.competitions.map((c) => [c.id, c.name]) ?? []),
    [query.data],
  );
  const latestFirst = useMemo(() => (streak ? [...streak.timeline].reverse() : []), [streak]);

  const describeRun = (label: string, run: StreakRun) => {
    if (run.length === 0 || !run.fromId || !run.toId) return null;
    const range = run.fromId === run.toId ? names.get(run.fromId) : `${names.get(run.fromId)} to ${names.get(run.toId)}`;
    return `${label}: ${range}.`;
  };

  return (
    <>
      <Card variant="static">
        <WcaIdForm
          value={wcaId}
          onSubmit={(id) => {
            setShown(PAGE);
            params.set({ id });
          }}
          loading={query.status === "loading"}
        />
      </Card>

      {query.status === "loading" && <ToolLoading label="Replaying results" />}
      {query.status === "error" && (
        <ToolError error={query.error} onRetry={query.retry} subject={wcaId ?? undefined} />
      )}

      {query.status === "success" && streak && (
        <Card as="section" variant="static" aria-label="Record streak">
          <ResultHeader
            person={query.data.person}
            shareTitle="Record streak"
            getCsv={() => ({
              fileName: csvFileName("record-streak", query.data.person.wcaId),
              content: toCsv(
                ["Date", "Competition", "Records set or tied", "Streak"],
                streak.timeline.map((row) => [
                  row.competition.startDate,
                  row.competition.name,
                  row.records.map((r) => `${recordLabel(r)}${r.tied ? " (tied)" : ""}`).join("; "),
                  row.streakAfter,
                ]),
              ),
            })}
          />
          {streak.timeline.length === 0 ? (
            <EmptyState
              icon={<History aria-hidden />}
              title="No results yet"
              description="This competitor has no results to replay."
            />
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3">
                <StatTile label="Current streak" value={streak.current.length} tone="primary" size="sm" mobileLayout="row" />
                <StatTile label="Longest streak" value={streak.longest.length} size="sm" mobileLayout="row" />
                <StatTile
                  label="Record competitions"
                  value={`${streak.timeline.filter((t) => t.isRecordCompetition).length} / ${streak.timeline.length}`}
                  size="sm"
                  mobileLayout="row"
                />
              </div>
              <div className="hidden sm:block mt-2 space-y-0.5">
                {[describeRun("Current", streak.current), describeRun("Longest", streak.longest)]
                  .filter(Boolean)
                  .map((line) => (
                    <p key={line} className="type-caption">
                      {line}
                    </p>
                  ))}
              </div>
              <div className="mt-4" />
              <ResultsList
                caption={`Competitions for ${query.data.person.name}, latest first`}
                columns={COLUMNS}
                rows={latestFirst.slice(0, shown)}
                rowKey={(row) => row.competition.id}
              />
              {latestFirst.length > shown && (
                <div className="mt-4 flex justify-center">
                  <Button size="sm" variant="secondary" onClick={() => setShown(latestFirst.length)}>
                    Show all {latestFirst.length}
                  </Button>
                </div>
              )}
              {streak.unmatchedCompetitionIds.length > 0 && (
                <p className="mt-3 type-caption">
                  {streak.unmatchedCompetitionIds.length} competition(s) skipped: no date from the WCA.
                </p>
              )}
            </>
          )}
        </Card>
      )}
    </>
  );
}

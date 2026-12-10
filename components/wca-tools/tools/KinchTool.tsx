"use client";

import { useMemo } from "react";
import { Card, ProgressBar, StatTile } from "@/components/ui";
import { readWcaIdParam, useToolSearchParams } from "@/lib/hooks/useToolSearchParams";
import { useWcaToolQuery } from "@/lib/hooks/useWcaToolQuery";
import { wcaToolsClient } from "@/lib/wca-tools/client";
import { csvFileName, toCsv } from "@/lib/wca-tools/csv";
import { eventName, toolEventIds } from "@/lib/wca-tools/events";
import { calculateKinch, formatKinch } from "@/lib/wca-tools/kinch";
import type { KinchEventScore } from "@/lib/wca-tools/kinch";
import { formatWcaValue } from "@/lib/wca-tools/result-format";
import { isScopeKind, recordsForScope, scopeLabel } from "@/lib/wca-tools/scope";
import type { ScopeKind } from "@/lib/wca-tools/types";
import { EventCell, eventIcon, eventTitle } from "../EventCell";
import { ResultHeader } from "../ResultHeader";
import { ResultsList } from "../ResultsList";
import type { ResultsColumn } from "../ResultsList";
import { ScopeControl } from "../ScopeControl";
import { ToolError, ToolLoading } from "../ToolStatus";
import { WcaIdForm } from "../WcaIdForm";

function basisLabel(row: KinchEventScore): string {
  if (!row.basis) return "—";
  if (row.mode === "multi") return "Points";
  return row.basis === "single" ? "Single" : "Average";
}

function formatValue(row: KinchEventScore, value: number | null): string {
  return formatWcaValue(value, row.eventId, row.basis ?? "single");
}

const COLUMNS: ResultsColumn<KinchEventScore>[] = [
  {
    key: "event",
    header: "Event",
    mobile: "title",
    render: (row) => <EventCell eventId={row.eventId} />,
    icon: (row) => eventIcon(row.eventId),
    renderMobile: (row) => eventTitle(row.eventId),
  },
  {
    key: "basis",
    header: "Counts",
    mobile: "caption",
    captionLabel: false,
    render: basisLabel,
    renderMobile: (row) => (row.basis ? basisLabel(row) : "No result"),
  },
  {
    key: "personal",
    header: "PR",
    align: "right",
    mobile: "caption",
    captionLine: 1,
    className: "font-mono tabular-nums text-(--text-primary)",
    render: (row) => formatValue(row, row.personal),
    renderMobile: (row) => (row.basis ? <span className="font-mono">{formatValue(row, row.personal)}</span> : null),
  },
  {
    key: "record",
    header: "Record",
    align: "right",
    mobile: "caption",
    captionLine: 1,
    className: "font-mono tabular-nums",
    render: (row) => formatValue(row, row.record),
    renderMobile: (row) => (row.basis ? <span className="font-mono">{formatValue(row, row.record)}</span> : null),
  },
  {
    key: "score",
    header: "Score",
    align: "right",
    mobile: "value",
    render: (row) => (
      <div className="flex items-center justify-end gap-3">
        <ProgressBar
          value={row.score}
          size="sm"
          label={`${eventName(row.eventId)} Kinch score`}
          className="w-20"
        />
        <span className="font-mono tabular-nums text-(--text-primary) w-14 text-right">
          {formatKinch(row.score)}
        </span>
      </div>
    ),
    renderMobile: (row) => formatKinch(row.score),
  },
];

export default function KinchTool() {
  const params = useToolSearchParams();
  const wcaId = readWcaIdParam(params.get("id"));
  const scopeParam = params.get("scope");
  const scope: ScopeKind = isScopeKind(scopeParam) ? scopeParam : "world";

  const query = useWcaToolQuery(wcaId, async (signal) => {
    const [person, records] = await Promise.all([
      wcaToolsClient.person(wcaId as string, signal),
      wcaToolsClient.records(signal),
    ]);
    return { person, records };
  });

  const result = useMemo(() => {
    if (!query.data) return null;
    const { person, records } = query.data;
    return calculateKinch(person.personalRecords, recordsForScope(records, person, scope), toolEventIds());
  }, [query.data, scope]);

  return (
    <>
      <Card variant="static">
        <WcaIdForm
          value={wcaId}
          onSubmit={(id) => params.set({ id })}
          loading={query.status === "loading"}
          submitLabel="Calculate"
        />
      </Card>

      {query.status === "loading" && <ToolLoading label="Calculating Kinch score" />}
      {query.status === "error" && (
        <ToolError error={query.error} onRetry={query.retry} subject={wcaId ?? undefined} />
      )}

      {query.status === "success" && result && (
        <Card as="section" variant="static" aria-label="Kinch score">
          <ResultHeader
            person={query.data.person}
            shareTitle="Kinch score"
            getCsv={() => ({
              fileName: csvFileName("kinch", query.data.person.wcaId, scope),
              content: toCsv(
                ["Event", "Counts", "Personal", "Record", "Score"],
                result.events.map((row) => [
                  eventName(row.eventId),
                  basisLabel(row),
                  formatValue(row, row.personal),
                  formatValue(row, row.record),
                  formatKinch(row.score),
                ]),
              ),
            })}
          />
          <div className="mb-4">
            <ScopeControl
              value={scope}
              onChange={(next) => params.set({ scope: next === "world" ? null : next })}
              person={query.data.person}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3 mb-4">
            <StatTile
              label={`Kinch score (${scopeLabel(query.data.person, scope)})`}
              value={formatKinch(result.overall)}
              tone="primary"
              size="sm"
              mobileLayout="row"
            />
            <StatTile
              label="Events scored"
              value={`${result.scoredEvents} / ${result.events.length}`}
              size="sm"
              mobileLayout="row"
            />
          </div>
          <ResultsList
            caption={`Kinch score per event for ${query.data.person.name}`}
            columns={COLUMNS}
            rows={result.events}
            rowKey={(row) => row.eventId}
            rowMuted={(row) => row.basis === null}
          />
        </Card>
      )}
    </>
  );
}

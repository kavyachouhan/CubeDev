"use client";

import { useMemo } from "react";
import { Alert, Badge, Button, Card, StatTile } from "@/components/ui";
import { readWcaIdParam, useToolSearchParams } from "@/lib/hooks/useToolSearchParams";
import { useWcaToolQuery } from "@/lib/hooks/useWcaToolQuery";
import { wcaToolsClient } from "@/lib/wca-tools/client";
import { csvFileName, toCsv } from "@/lib/wca-tools/csv";
import { eventName, toolEventIds } from "@/lib/wca-tools/events";
import { formatWcaValue } from "@/lib/wca-tools/result-format";
import { isScopeKind, scopeKeyFor, scopeLabel } from "@/lib/wca-tools/scope";
import { calculateSumOfRanks } from "@/lib/wca-tools/sum-of-ranks";
import type { SorRow } from "@/lib/wca-tools/sum-of-ranks";
import type { RankType, ScopeKind } from "@/lib/wca-tools/types";
import { EventCell, eventIcon, eventTitle } from "../EventCell";
import { ResultHeader } from "../ResultHeader";
import { ResultsList } from "../ResultsList";
import type { ResultsColumn } from "../ResultsList";
import { ScopeControl } from "../ScopeControl";
import { ToolFilter } from "../ToolFilter";
import { ToolError, ToolLoading } from "../ToolStatus";
import { WcaIdForm } from "../WcaIdForm";

const number = new Intl.NumberFormat("en-US");

function columns(type: RankType): ResultsColumn<SorRow>[] {
  return [
    {
      key: "event",
      header: "Event",
      mobile: "title",
      render: (row) => <EventCell eventId={row.eventId} />,
      icon: (row) => eventIcon(row.eventId),
      renderMobile: (row) => eventTitle(row.eventId),
    },
    {
      key: "result",
      header: type === "single" ? "Single" : "Average",
      align: "right",
      mobile: "caption",
      className: "font-mono tabular-nums",
      render: (row) => <span className="font-mono">{formatWcaValue(row.personalBest, row.eventId, type)}</span>,
      renderMobile: (row) =>
        row.personalBest === null ? null : (
          <span className="font-mono">{formatWcaValue(row.personalBest, row.eventId, type)}</span>
        ),
    },
    {
      key: "rank",
      header: "Rank",
      align: "right",
      mobile: "caption",
      render: (row) =>
        row.rank !== null ? (
          <span className="font-mono tabular-nums text-(--text-primary)">{number.format(row.rank)}</span>
        ) : (
          <Badge tone="warning">Not ranked</Badge>
        ),
      captionLabel: false,
      // On phones the value is the rank itself; only flag unranked events.
      renderMobile: (row) => (row.rank === null ? <span className="text-(--warning)">Not ranked</span> : null),
    },
    {
      key: "adds",
      header: "Adds",
      align: "right",
      mobile: "value",
      className: "font-mono tabular-nums text-(--text-primary)",
      render: (row) => (row.contribution === null ? "?" : number.format(row.contribution)),
    },
  ];
}

export default function SumOfRanksTool() {
  const params = useToolSearchParams();
  const wcaId = readWcaIdParam(params.get("id"));
  const scopeParam = params.get("scope");
  const scope: ScopeKind = isScopeKind(scopeParam) ? scopeParam : "world";
  const type: RankType = params.get("type") === "average" ? "average" : "single";

  const personQuery = useWcaToolQuery(wcaId, (signal) => wcaToolsClient.person(wcaId as string, signal));
  const scopeKey = personQuery.data ? scopeKeyFor(personQuery.data, scope) : null;
  const totalsQuery = useWcaToolQuery(scopeKey ? `${scopeKey}|${type}` : null, (signal) =>
    wcaToolsClient.rankTotals(scopeKey as string, type, signal),
  );

  const person = personQuery.data;
  const totalsSettled =
    totalsQuery.status === "success" || totalsQuery.status === "error" || Boolean(person && !scopeKey);

  const result = useMemo(() => {
    if (!person || !totalsSettled) return null;
    return calculateSumOfRanks({
      personalRecords: person.personalRecords,
      type,
      scope,
      eventIds: toolEventIds(),
      totals: totalsQuery.data?.totals ?? null,
    });
  }, [person, totalsSettled, totalsQuery.data, type, scope]);

  const loading = personQuery.status === "loading" || (personQuery.status === "success" && !totalsSettled);

  return (
    <>
      <Card variant="static">
        <WcaIdForm value={wcaId} onSubmit={(id) => params.set({ id })} loading={loading} submitLabel="Calculate" />
      </Card>

      {loading && <ToolLoading label="Calculating sum of ranks" />}
      {personQuery.status === "error" && (
        <ToolError error={personQuery.error} onRetry={personQuery.retry} subject={wcaId ?? undefined} />
      )}

      {person && result && (
        <Card as="section" variant="static" aria-label="Sum of ranks">
          <ResultHeader
            person={person}
            shareTitle="Sum of ranks"
            getCsv={() => ({
              fileName: csvFileName("sum-of-ranks", person.wcaId, scope, type),
              content: toCsv(
                ["Event", type === "single" ? "Single" : "Average", "Rank", "Adds"],
                result.rows.map((row) => [
                  eventName(row.eventId),
                  formatWcaValue(row.personalBest, row.eventId, type),
                  row.rank ?? "Not ranked",
                  row.contribution ?? "—",
                ]),
              ),
            })}
          />
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <ToolFilter
              label="Result type"
              value={type}
              onChange={(next) => params.set({ type: next === "single" ? null : next })}
              options={[
                { value: "single", label: "Single" },
                { value: "average", label: "Average" },
              ]}
            />
            <ScopeControl
              value={scope}
              onChange={(next) => params.set({ scope: next === "world" ? null : next })}
              person={person}
            />
          </div>

          {result.total === null && (
            <Alert
              tone="warning"
              title="Partial total"
              className="mb-4"
              action={
                totalsQuery.status === "error" ? (
                  <Button size="sm" variant="secondary" onClick={totalsQuery.retry}>
                    Try again
                  </Button>
                ) : undefined
              }
            >
              {totalsQuery.status === "error"
                ? "Unranked events can't be counted right now."
                : `Couldn't count ${result.unknownEvents.map(eventName).join(", ")}.`}
            </Alert>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3 mb-4">
            <StatTile
              label={`${result.total === null ? "Partial sum" : "Sum of ranks"} (${scopeLabel(person, scope)})`}
              value={number.format(result.total ?? result.partialTotal)}
              tone={result.total === null ? "warning" : "primary"}
              size="sm"
              mobileLayout="row"
            />
            <StatTile
              label="Events ranked"
              value={`${result.rankedEvents} / ${result.rows.length}`}
              size="sm"
              mobileLayout="row"
            />
          </div>
          <ResultsList
            caption={`Sum of ranks per event for ${person.name}`}
            columns={columns(type)}
            rows={result.rows}
            rowKey={(row) => row.eventId}
            rowMuted={(row) => row.rank === null}
          />
          <p className="mt-3 type-caption">
            Lower is better. Unranked events add the number of people ranked in them.
          </p>
        </Card>
      )}
    </>
  );
}

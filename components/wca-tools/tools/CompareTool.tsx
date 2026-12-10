"use client";

import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { AlertCircle, Download, Plus, Share2, X } from "lucide-react";
import { Button, Card, CardHeader, IconButton, Input, ShareMenu, ShareRow, StatTile, Table } from "@/components/ui";
import { cx } from "@/lib/cx";
import { readWcaIdParam, useToolSearchParams } from "@/lib/hooks/useToolSearchParams";
import { useWcaToolQuery } from "@/lib/hooks/useWcaToolQuery";
import { isWcaIdentifier, normalizeIdentifier } from "@/lib/identifier-utils";
import { wcaToolsClient } from "@/lib/wca-tools/client";
import { compareEvent, countWins } from "@/lib/wca-tools/compare";
import type { EventComparison } from "@/lib/wca-tools/compare";
import { csvFileName, toCsv } from "@/lib/wca-tools/csv";
import { eventName, toolEventIds } from "@/lib/wca-tools/events";
import { calculateKinch, formatKinch } from "@/lib/wca-tools/kinch";
import { formatWcaValue } from "@/lib/wca-tools/result-format";
import { isScopeKind, rankFor } from "@/lib/wca-tools/scope";
import type { RankType, ScopeKind, WcaPerson } from "@/lib/wca-tools/types";
import { EventCell } from "../EventCell";
import { ScopeControl } from "../ScopeControl";
import { ToolFilter } from "../ToolFilter";
import { ToolError, ToolLoading } from "../ToolStatus";
import { INVALID_WCA_ID } from "../WcaIdForm";
import { downloadCsv } from "../download-csv";

const MAX_PEOPLE = 4;
const MIN_PEOPLE = 2;

/** Thrown when one of several lookups fails, so the UI can name the ID. */
class LookupError extends Error {
  constructor(
    readonly wcaId: string,
    readonly cause: unknown,
  ) {
    super(`Lookup failed for ${wcaId}`);
  }
}

function parseIds(raw: string | null): string[] {
  if (!raw) return [];
  const ids = raw
    .split(",")
    .map(readWcaIdParam)
    .filter((id): id is string => id !== null);
  return [...new Set(ids)].slice(0, MAX_PEOPLE);
}

interface IdsFormProps {
  value: string[];
  onSubmit: (ids: string[]) => void;
  loading: boolean;
}

/** Two to four WCA IDs, validated and de-duplicated. */
function IdsForm({ value, onSubmit, loading }: IdsFormProps) {
  const [drafts, setDrafts] = useState<string[]>(() =>
    value.length >= MIN_PEOPLE ? value : [...value, "", ""].slice(0, MIN_PEOPLE),
  );
  const [errors, setErrors] = useState<(string | null)[]>([]);

  useEffect(() => {
    if (value.length >= MIN_PEOPLE) setDrafts(value);
  }, [value]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const normalized = drafts.map((d) => normalizeIdentifier(d));
    const nextErrors = normalized.map((id, i) => {
      if (!isWcaIdentifier(id)) return INVALID_WCA_ID;
      if (normalized.indexOf(id) !== i) return "Already in the list.";
      return null;
    });
    setErrors(nextErrors);
    if (nextErrors.some(Boolean)) return;
    onSubmit(normalized);
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2 sm:gap-3">
        {drafts.map((draft, i) => (
          <div key={i}>
            <div className="flex items-center gap-1">
              <Input
                value={draft}
                onChange={(e) => {
                  const next = e.target.value.toUpperCase();
                  setDrafts((prev) => prev.map((d, j) => (j === i ? next : d)));
                  setErrors((prev) => prev.map((err, j) => (j === i ? null : err)));
                }}
                aria-label={`Competitor ${i + 1} WCA ID`}
                aria-invalid={errors[i] ? true : undefined}
                placeholder={`Competitor ${i + 1} WCA ID`}
                maxLength={10}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                className="flex-1 min-w-0 font-mono"
              />
              {drafts.length > MIN_PEOPLE && (
                <IconButton
                  aria-label={`Remove competitor ${i + 1}`}
                  icon={<X />}
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    setDrafts((prev) => prev.filter((_, j) => j !== i));
                    setErrors((prev) => prev.filter((_, j) => j !== i));
                  }}
                />
              )}
            </div>
            {errors[i] && (
              <p role="alert" className="mt-1 flex items-start gap-1.5 text-xs text-(--error) font-inter">
                <AlertCircle className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden />
                {errors[i]}
              </p>
            )}
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          iconLeft={<Plus className="w-4 h-4" />}
          disabled={drafts.length >= MAX_PEOPLE}
          onClick={() => setDrafts((prev) => [...prev, ""])}
        >
          Add
        </Button>
        <Button type="submit" loading={loading}>
          Compare
        </Button>
      </div>
    </form>
  );
}

interface CellProps {
  comparison: EventComparison;
  index: number;
  person: WcaPerson;
  type: RankType;
  scope: ScopeKind;
}

function leads(c: EventComparison, i: number) {
  return c.leaders.includes(i) && c.values.filter((v) => v !== null).length > 1;
}

function ResultValue({ comparison: c, index: i, person, type, scope }: CellProps) {
  const rank = rankFor(person.personalRecords[c.eventId]?.[type], scope);
  const best = leads(c, i);
  return (
    <>
      <span
        className={cx(
          "block font-mono tabular-nums",
          best ? "text-(--primary) font-semibold" : "text-(--text-primary)",
        )}
      >
        {formatWcaValue(c.values[i], c.eventId, type)}
        {best && <span className="sr-only"> (best)</span>}
      </span>
      {rank !== null && <span className="block type-caption font-mono">#{rank.toLocaleString("en-US")}</span>}
    </>
  );
}

export default function CompareTool() {
  const params = useToolSearchParams();
  const ids = parseIds(params.get("ids"));
  const key = ids.length >= MIN_PEOPLE ? ids.join(",") : null;
  const scopeParam = params.get("scope");
  const scope: ScopeKind = isScopeKind(scopeParam) ? scopeParam : "world";
  const type: RankType = params.get("type") === "single" ? "single" : "average";

  const query = useWcaToolQuery(key, async (signal) => {
    const [people, records] = await Promise.all([
      Promise.all(
        ids.map((id) =>
          wcaToolsClient.person(id, signal).catch((cause: unknown) => {
            throw new LookupError(id, cause);
          }),
        ),
      ),
      wcaToolsClient.records(signal),
    ]);
    return { people, records };
  });

  const view = useMemo(() => {
    if (!query.data) return null;
    const { people, records } = query.data;
    const eventIds = toolEventIds();
    const comparisons = eventIds.map((id) => compareEvent(id, people.map((p) => p.personalRecords), type));
    return {
      people,
      // Events nobody has a result in add nothing to a comparison.
      comparisons: comparisons.filter((c) => c.values.some((v) => v !== null)),
      wins: countWins(comparisons, people.length),
      kinch: people.map((p) => calculateKinch(p.personalRecords, records.world, eventIds).overall),
    };
  }, [query.data, type]);

  const lookupError = query.error instanceof LookupError ? query.error : null;

  return (
    <>
      <Card variant="static">
        <IdsForm value={ids} onSubmit={(next) => params.set({ ids: next.join(",") })} loading={query.status === "loading"} />
      </Card>

      {query.status === "loading" && <ToolLoading label="Loading competitors" />}
      {query.status === "error" && (
        <ToolError
          error={lookupError ? lookupError.cause : query.error}
          onRetry={query.retry}
          subject={lookupError?.wcaId}
        />
      )}

      {view && (
        <Card as="section" variant="static" aria-label="Comparison">
          <CardHeader
            as="h2"
            title="Head to head"
            actions={
              <ShareMenu
                title="Share comparison"
                data={() => ({
                  title: "WCA comparison",
                  text: view.people.map((p) => p.name).join(" vs "),
                  url: window.location.href,
                })}
                trigger={(props) => (
                  <Button {...props} size="sm" variant="secondary" aria-label="Share" iconLeft={<Share2 className="w-4 h-4" />}>
                    <span className="hidden sm:inline">Share</span>
                  </Button>
                )}
              >
                {(close) => (
                  <ShareRow
                    icon={<Download className="w-4 h-4" />}
                    label="Download CSV"
                    onClick={() => {
                      downloadCsv({
                        fileName: csvFileName("compare", ...view.people.map((p) => p.wcaId), type),
                        content: toCsv(
                          ["Event", ...view.people.map((p) => `${p.name} (${p.wcaId})`)],
                          view.comparisons.map((c) => [
                            eventName(c.eventId),
                            // formatWcaValue shows a missing result as "—".
                            ...c.values.map((v) => formatWcaValue(v, c.eventId, type)),
                          ]),
                        ),
                      });
                      close();
                    }}
                  />
                )}
              </ShareMenu>
            }
          />
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <ToolFilter
              label="Result type"
              value={type}
              onChange={(next) => params.set({ type: next === "average" ? null : next })}
              options={[
                { value: "average", label: "Average" },
                { value: "single", label: "Single" },
              ]}
            />
            <ScopeControl value={scope} onChange={(next) => params.set({ scope: next === "world" ? null : next })} />
          </div>

          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3 mb-4">
            {view.people.map((p, i) => (
              <li key={p.wcaId}>
                <StatTile
                  label={p.name}
                  value={`${view.wins[i]} ${view.wins[i] === 1 ? "win" : "wins"}`}
                  hint={`Kinch ${formatKinch(view.kinch[i])} · ${p.wcaId}`}
                  size="sm"
                  mono={false}
                />
              </li>
            ))}
          </ul>

          {/* Desktop: one column per competitor. */}
          <Table.Scroll className="hidden md:block">
            <Table>
              <caption className="sr-only">
                {type === "single" ? "Single" : "Average"} personal records compared by event
              </caption>
              <Table.Head>
                <Table.Row>
                  <Table.HeaderCell>Event</Table.HeaderCell>
                  {view.people.map((p) => (
                    <Table.HeaderCell key={p.wcaId} align="right" className="normal-case tracking-normal">
                      <span className="block truncate max-w-40 ml-auto">{p.name}</span>
                    </Table.HeaderCell>
                  ))}
                </Table.Row>
              </Table.Head>
              <Table.Body>
                {view.comparisons.map((c) => (
                  <Table.Row key={c.eventId}>
                    <Table.Cell>
                      <EventCell eventId={c.eventId} />
                    </Table.Cell>
                    {view.people.map((p, i) => (
                      <Table.Cell key={p.wcaId} align="right">
                        <ResultValue comparison={c} index={i} person={p} type={type} scope={scope} />
                      </Table.Cell>
                    ))}
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
          </Table.Scroll>

          {/* Phones: one block per event, one line per competitor. */}
          <ul className="md:hidden space-y-2" aria-label="Results by event">
            {view.comparisons.map((c) => (
              <li
                key={c.eventId}
                className="rounded-(--radius-control) border border-(--border) bg-(--surface-elevated) p-3"
              >
                <EventCell eventId={c.eventId} />
                <dl className="mt-2 space-y-1.5">
                  {view.people.map((p, i) => (
                    <div key={p.wcaId} className="flex items-center justify-between gap-3">
                      <dt className="min-w-0 truncate text-sm text-(--text-secondary)">{p.name}</dt>
                      <dd className="shrink-0 text-right">
                        <ResultValue comparison={c} index={i} person={p} type={type} scope={scope} />
                      </dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
          <p className="mt-3 type-caption">Best result highlighted. Wins count outright leads.</p>
        </Card>
      )}
    </>
  );
}

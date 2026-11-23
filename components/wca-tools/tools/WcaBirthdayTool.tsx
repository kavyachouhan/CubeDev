"use client";

import { useMemo } from "react";
import { CalendarDays, ExternalLink, PartyPopper } from "lucide-react";
import { Alert, Card, EmptyState, StatTile } from "@/components/ui";
import { readWcaIdParam, useToolSearchParams } from "@/lib/hooks/useToolSearchParams";
import { useWcaToolQuery } from "@/lib/hooks/useWcaToolQuery";
import { wcaToolsClient } from "@/lib/wca-tools/client";
import { calculateWcaAge, formatDisplayDate, localIsoDate } from "@/lib/wca-tools/wca-age";
import { ResultHeader } from "../ResultHeader";
import { ToolError, ToolLoading } from "../ToolStatus";
import { WcaIdForm } from "../WcaIdForm";

const days = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "day" : "days"}`;
const years = (n: number) => `${n} ${n === 1 ? "year" : "years"}`;

export default function WcaBirthdayTool() {
  const params = useToolSearchParams();
  const wcaId = readWcaIdParam(params.get("id"));

  const query = useWcaToolQuery(wcaId, async (signal) => {
    const [person, competitions] = await Promise.all([
      wcaToolsClient.person(wcaId as string, signal),
      wcaToolsClient.competitions(wcaId as string, signal),
    ]);
    return { person, competitions };
  });

  const view = useMemo(() => {
    if (!query.data) return null;
    const today = localIsoDate();
    // Ignore any competition that hasn't started yet.
    const first =
      query.data.competitions
        .filter((c) => c.startDate <= today)
        .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id))[0] ?? null;
    return { first, age: first ? calculateWcaAge(first.startDate, today) : null };
  }, [query.data]);

  return (
    <>
      <Card variant="static">
        <WcaIdForm value={wcaId} onSubmit={(id) => params.set({ id })} loading={query.status === "loading"} />
      </Card>

      {query.status === "loading" && <ToolLoading label="Finding first competition" />}
      {query.status === "error" && (
        <ToolError error={query.error} onRetry={query.retry} subject={wcaId ?? undefined} />
      )}

      {query.status === "success" && view && (
        <Card as="section" variant="static" aria-label="WCA birthday">
          <ResultHeader person={query.data.person} shareTitle="WCA birthday" />
          {!view.first || !view.age ? (
            <EmptyState
              icon={<CalendarDays aria-hidden />}
              title="No past competitions"
              description="This competitor hasn't competed yet."
            />
          ) : (
            <div className="space-y-4">
              {view.age.isAnniversary && (
                <Alert tone="success" icon={<PartyPopper className="w-4 h-4" />} title="Happy WCA birthday!">
                  {years(view.age.years)} since the first competition, today.
                </Alert>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3">
                <StatTile
                  label="WCA age"
                  value={years(view.age.years)}
                  tone="primary"
                  size="sm"
                  mono={false}
                  mobileLayout="row"
                />
                <StatTile
                  label="Next WCA birthday"
                  value={formatDisplayDate(view.age.nextAnniversary)}
                  size="sm"
                  mono={false}
                  mobileLayout="row"
                />
                <StatTile
                  label={`Days until ${years(view.age.nextYears)}`}
                  value={view.age.daysUntilNext === 0 ? "Today" : view.age.daysUntilNext.toLocaleString("en-US")}
                  size="sm"
                  mobileLayout="row"
                />
              </div>
              <div className="rounded-(--radius-control) border border-(--border) bg-(--surface-elevated) p-3">
                <p className="type-caption">First competition</p>
                <a
                  href={`https://www.worldcubeassociation.org/competitions/${encodeURIComponent(view.first.id)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-0.5 inline-flex items-start gap-1.5 type-label text-(--primary) hover:underline"
                >
                  {view.first.name}
                  <ExternalLink className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
                <p className="type-caption mt-0.5">
                  {formatDisplayDate(view.first.startDate)}
                  {view.first.city ? ` · ${view.first.city}` : ""} · {days(view.age.daysSinceFirst)} ago
                </p>
              </div>
            </div>
          )}
        </Card>
      )}
    </>
  );
}

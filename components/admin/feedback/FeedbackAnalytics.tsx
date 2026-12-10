"use client";

import { useEffect, useMemo, useState } from "react";
import { useConvex, usePaginatedQuery, useQuery } from "convex/react";
import { ChevronRight, Download, FileJson, FileSpreadsheet, Gauge, Inbox, MessageSquare, Users, UserX } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { AdminCollapsibleCard } from "@/components/admin/AdminCollapsibleCard";
import { AdminStatCard } from "@/components/admin/AdminStatCard";
import { AdminSelect } from "@/components/admin/AdminDropdown";
import { StatCardsRowSkeleton } from "@/components/admin/AdminSkeletons";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Menu, SelectMenu } from "@/components/ui/Menu";
import { SkeletonCard, SkeletonList } from "@/components/ui/Skeleton";
import { Table } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import { formatAnswer } from "@/lib/feedback/analytics";
import { downloadFile, toCsv } from "@/lib/feedback/export";
import { LIFECYCLE_LABELS } from "@/lib/feedback/lifecycle";
import { DAY_MS } from "@/lib/feedback/types";
import { FieldResultCard } from "./FieldResultCard";
import { ResponseDetail } from "./ResponseDetail";
import { LifecycleBadge, REVIEW_STATUS_TONE, convexErrorMessage, formatDate, formatDateTime } from "./shared";

type RangePreset = "7" | "30" | "90" | "365" | "all";
type ReviewFilter = "all" | "new" | "reviewed" | "archived";
type AudienceFilter = "all" | "signed_in" | "anonymous";

const RANGE_OPTIONS: { value: RangePreset; label: string }[] = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "365", label: "Last 12 months" },
  { value: "all", label: "All time" },
];

const REVIEW_OPTIONS: { value: ReviewFilter; label: string }[] = [
  { value: "all", label: "All statuses" },
  { value: "new", label: "New" },
  { value: "reviewed", label: "Reviewed" },
  { value: "archived", label: "Archived" },
];

const AUDIENCE_OPTIONS: { value: AudienceFilter; label: string }[] = [
  { value: "all", label: "Everyone" },
  { value: "signed_in", label: "Signed in" },
  { value: "anonymous", label: "Anonymous" },
];

const PAGE_SIZE = 20;

function FilterLabel({ children }: { children: string }) {
  return <span className="type-label block mb-1.5">{children}</span>;
}

export function FeedbackAnalytics() {
  const convex = useConvex();
  const toast = useToast();
  const [range, setRange] = useState<RangePreset>("all");
  const [formId, setFormId] = useState<Id<"feedbackForms"> | null>(null);
  const [review, setReview] = useState<ReviewFilter>("all");
  const [audience, setAudience] = useState<AudienceFilter>("all");
  const [openResponse, setOpenResponse] = useState<Id<"feedbackResponses"> | null>(null);
  const [exporting, setExporting] = useState(false);

  // Stable `from` per preset so the live queries don't re-subscribe every render.
  const from = useMemo(() => (range === "all" ? undefined : Date.now() - Number(range) * DAY_MS), [range]);

  const overview = useQuery(api.feedbackAnalytics.getOverview, { from });

  // Default to the form with the most responses once the overview loads.
  useEffect(() => {
    if (formId || !overview?.forms.length) return;
    const busiest = [...overview.forms].sort((a, b) => b.responseCount - a.responseCount)[0];
    setFormId(busiest._id);
  }, [overview, formId]);

  const filters = {
    from,
    reviewStatus: review === "all" ? undefined : review,
    audience: audience === "all" ? undefined : audience,
  };
  const filtered = range !== "all" || review !== "all" || audience !== "all";

  const summary = useQuery(api.feedbackAnalytics.getFormSummary, formId ? { formId, ...filters } : "skip");
  const responses = usePaginatedQuery(
    api.feedbackAnalytics.listResponses,
    formId ? { formId, ...filters } : "skip",
    { initialNumItems: PAGE_SIZE },
  );

  const exportAs = async (kind: "csv" | "json") => {
    if (!formId) return;
    setExporting(true);
    try {
      const data = await convex.query(api.feedbackAnalytics.exportResponses, { formId, ...filters });
      const stamp = new Date().toISOString().slice(0, 10);
      if (kind === "csv") {
        downloadFile(toCsv(data.form.fields, data.rows), `feedback-${data.form.slug}-${stamp}.csv`, "text/csv;charset=utf-8");
      } else {
        downloadFile(JSON.stringify(data, null, 2), `feedback-${data.form.slug}-${stamp}.json`, "application/json");
      }
      if (data.truncated) toast.warning("Export limited to the 5,000 most recent responses. Narrow the date range for older ones.");
    } catch (error) {
      toast.error(convexErrorMessage(error, "Export failed"));
    } finally {
      setExporting(false);
    }
  };

  const resetFilters = () => {
    setRange("all");
    setReview("all");
    setAudience("all");
  };

  if (overview === undefined) {
    return (
      <div className="space-y-6">
        <SkeletonCard lines={2} />
        <StatCardsRowSkeleton />
      </div>
    );
  }

  if (overview.forms.length === 0) {
    return (
      <Card variant="static">
        <EmptyState
          icon={<MessageSquare />}
          title="No feedback forms yet"
          description="Create a form in the Forms tab. To bring in historical surveys, run: npx convex run feedbackMigrations:seedLegacyForms"
        />
      </Card>
    );
  }

  const selected = overview.forms.find((f) => f._id === formId);
  const analytics = summary?.analytics;
  const fieldsById = new Map((summary?.form.fields ?? []).map((f) => [f.id, f]));
  const answeredResults = analytics?.fields.filter((r) => r.answered > 0) ?? [];
  const unanswered = (analytics?.fields.length ?? 0) - answeredResults.length;
  const firstTextField = summary?.form.fields.find((f) => f.type === "long_text" || f.type === "short_text");
  const npsResult = analytics?.fields.find((r) => r.kind === "numeric" && r.nps);
  const nps = npsResult?.kind === "numeric" ? npsResult.nps : undefined;
  const maxWeek = Math.max(1, ...(analytics?.weekly.map((w) => w.count) ?? [1]));

  const preview = (r: { answers: Record<string, unknown> }) =>
    firstTextField ? formatAnswer(firstTextField, r.answers[firstTextField.id]) : "";

  return (
    <div className="space-y-6">
      {overview.unassigned > 0 && (
        <Alert tone="warning">
          {overview.unassigned} historical response{overview.unassigned === 1 ? " is" : "s are"} not linked to a form yet.
          Run <code className="font-mono">npx convex run feedbackMigrations:backfillResponseFormIds</code>.
        </Alert>
      )}

      {/* Filters */}
      <Card variant="static" padding="md">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="min-w-0">
            <FilterLabel>Form</FilterLabel>
            <SelectMenu<Id<"feedbackForms">>
              label="Form"
              size="sm"
              value={formId}
              onChange={setFormId}
              searchable={overview.forms.length > 6}
              options={overview.forms.map((f) => ({
                value: f._id,
                label: f.name,
                textLabel: f.name,
                description: `${LIFECYCLE_LABELS[f.lifecycle]} · ${f.responseCount} response${f.responseCount === 1 ? "" : "s"}`,
              }))}
            />
          </div>
          <div className="min-w-0">
            <FilterLabel>Date range</FilterLabel>
            <AdminSelect<RangePreset> compact label="Date range" value={range} onChange={setRange} options={RANGE_OPTIONS} />
          </div>
          <div className="min-w-0">
            <FilterLabel>Review status</FilterLabel>
            <AdminSelect<ReviewFilter> compact label="Review status" value={review} onChange={setReview} options={REVIEW_OPTIONS} />
          </div>
          <div className="min-w-0">
            <FilterLabel>Respondent</FilterLabel>
            <AdminSelect<AudienceFilter> compact label="Respondent" value={audience} onChange={setAudience} options={AUDIENCE_OPTIONS} />
          </div>
        </div>
        {selected && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-4 pt-3 border-t border-(--border) type-caption">
            <LifecycleBadge lifecycle={selected.lifecycle} />
            <span>{selected.responseCount} total</span>
            <span aria-hidden>·</span>
            <span>{selected.newCount} new</span>
            <span aria-hidden>·</span>
            <span>Last response {formatDate(selected.lastResponseAt)}</span>
            <span aria-hidden>·</span>
            <span>v{selected.version}</span>
          </div>
        )}
      </Card>

      {summary === undefined || !analytics ? (
        <StatCardsRowSkeleton />
      ) : analytics.total === 0 ? (
        <Card variant="static">
          <EmptyState
            icon={<Inbox />}
            title={filtered ? "No responses match these filters" : "No responses yet"}
            description={
              filtered
                ? `${selected?.name ?? "This form"} has ${selected?.responseCount ?? 0} response${selected?.responseCount === 1 ? "" : "s"} in total.`
                : "Responses appear here as soon as someone submits this form."
            }
            action={
              filtered ? (
                <Button variant="secondary" onClick={resetFilters}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <>
          {summary.truncated && <Alert tone="info">Summaries use the 5,000 most recent responses in this range.</Alert>}

          <AdminCollapsibleCard title="Overview" storageKey="admin-feedback-overview-open">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <AdminStatCard title="Responses" value={analytics.total} icon={MessageSquare} />
              <AdminStatCard
                title="Signed in"
                value={analytics.signedIn}
                icon={Users}
                iconColor="text-(--info)"
                iconBgColor="bg-(--info)/10"
              />
              <AdminStatCard
                title="Anonymous"
                value={analytics.anonymous}
                icon={UserX}
                iconColor="text-(--text-secondary)"
                iconBgColor="bg-(--surface)"
              />
              {nps ? (
                <AdminStatCard
                  title="NPS"
                  value={nps.score}
                  icon={Gauge}
                  subValue={`${nps.promoters + nps.passives + nps.detractors} ratings`}
                  iconColor={nps.score >= 50 ? "text-(--success)" : nps.score >= 0 ? "text-(--warning)" : "text-(--error)"}
                  iconBgColor={nps.score >= 50 ? "bg-(--success)/10" : nps.score >= 0 ? "bg-(--warning)/10" : "bg-(--error)/10"}
                />
              ) : (
                <AdminStatCard
                  title="To review"
                  value={selected?.newCount ?? 0}
                  icon={Inbox}
                  iconColor="text-(--warning)"
                  iconBgColor="bg-(--warning)/10"
                />
              )}
            </div>

            {analytics.weekly.length > 1 && (
              <div className="mt-4 bg-(--surface-elevated) rounded-(--radius-card) p-3 sm:p-4 border border-(--border)">
                <h4 className="text-sm font-medium text-(--text-primary) font-statement mb-3">Responses per week</h4>
                <div className="flex items-end gap-1 h-24" role="img" aria-label="Weekly response counts">
                  {analytics.weekly.map((w) => (
                    <div
                      key={w.weekStart}
                      title={`Week of ${formatDate(w.weekStart)}: ${w.count}`}
                      className="flex-1 min-w-1 rounded-t-(--radius-badge) bg-(--primary)/70"
                      style={{ height: `${Math.max(4, (w.count / maxWeek) * 100)}%` }}
                    />
                  ))}
                </div>
              </div>
            )}
          </AdminCollapsibleCard>

          <AdminCollapsibleCard title="Results by question" storageKey="admin-feedback-results-open">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4">
              {answeredResults.map((result) => {
                const field = fieldsById.get(result.fieldId);
                return field ? (
                  <FieldResultCard key={result.fieldId} field={field} result={result} totalResponses={analytics.total} />
                ) : null;
              })}
            </div>
            {unanswered > 0 && (
              <p className="type-caption mt-3">
                {unanswered} question{unanswered === 1 ? " has" : "s have"} no answers in this range.
              </p>
            )}
          </AdminCollapsibleCard>
        </>
      )}

      {/* Individual responses */}
      {analytics && analytics.total > 0 && (
        <AdminCollapsibleCard
          title="Responses"
          storageKey="admin-feedback-responses-open"
          headerExtra={
            <Menu
              title="Export responses"
              items={[
                { label: "Export CSV", icon: <FileSpreadsheet />, onSelect: () => exportAs("csv") },
                { label: "Export JSON", icon: <FileJson />, onSelect: () => exportAs("json") },
              ]}
              trigger={(props) => (
                <Button {...props} size="sm" variant="secondary" iconLeft={<Download />} loading={exporting}>
                  Export
                </Button>
              )}
            />
          }
        >
          {responses.status === "LoadingFirstPage" ? (
            <SkeletonList rows={4} />
          ) : responses.results.length === 0 ? (
            <p className="type-caption">No responses match these filters.</p>
          ) : (
            <>
              {/* Desktop table */}
              <Table.Scroll className="hidden md:block">
                <Table>
                  <Table.Head>
                    <Table.Row>
                      <Table.HeaderCell>Submitted</Table.HeaderCell>
                      <Table.HeaderCell>From</Table.HeaderCell>
                      <Table.HeaderCell>Status</Table.HeaderCell>
                      <Table.HeaderCell>{firstTextField?.label ?? "Answers"}</Table.HeaderCell>
                      <Table.HeaderCell align="right">
                        <span className="sr-only">Open</span>
                      </Table.HeaderCell>
                    </Table.Row>
                  </Table.Head>
                  <Table.Body>
                    {responses.results.map((r) => (
                      <Table.Row key={r._id}>
                        <Table.Cell className="whitespace-nowrap text-(--text-primary)">{formatDateTime(r.createdAt)}</Table.Cell>
                        <Table.Cell className="max-w-40 truncate">{r.userName ?? "Anonymous"}</Table.Cell>
                        <Table.Cell>
                          <Badge tone={REVIEW_STATUS_TONE[r.reviewStatus]} size="sm">
                            {r.reviewStatus}
                          </Badge>
                        </Table.Cell>
                        <Table.Cell className="max-w-md truncate">
                          {preview(r) || `${Object.keys(r.answers).length} answers`}
                        </Table.Cell>
                        <Table.Cell align="right">
                          <Button size="sm" variant="ghost" iconRight={<ChevronRight />} onClick={() => setOpenResponse(r._id)}>
                            View
                          </Button>
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table>
              </Table.Scroll>

              {/* Mobile cards */}
              <ul className="md:hidden space-y-2">
                {responses.results.map((r) => (
                  <li key={r._id}>
                    <button
                      type="button"
                      onClick={() => setOpenResponse(r._id)}
                      className="w-full text-left bg-(--surface-elevated) rounded-(--radius-control) p-3 border border-(--border) hover:border-(--border-hover) transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-(--text-primary) font-inter truncate">
                          {r.userName ?? "Anonymous"}
                        </span>
                        <Badge tone={REVIEW_STATUS_TONE[r.reviewStatus]} size="sm">
                          {r.reviewStatus}
                        </Badge>
                      </div>
                      <p className="type-caption mt-0.5">{formatDateTime(r.createdAt)}</p>
                      {preview(r) && (
                        <p className="text-sm text-(--text-secondary) font-inter mt-2 line-clamp-2 break-words">{preview(r)}</p>
                      )}
                    </button>
                  </li>
                ))}
              </ul>

              {responses.status !== "Exhausted" && (
                <div className="pt-4 flex justify-center">
                  <Button
                    variant="secondary"
                    className="w-full sm:w-auto"
                    loading={responses.status === "LoadingMore"}
                    onClick={() => responses.loadMore(PAGE_SIZE)}
                  >
                    Load more
                  </Button>
                </div>
              )}
            </>
          )}
        </AdminCollapsibleCard>
      )}

      <ResponseDetail responseId={openResponse} onClose={() => setOpenResponse(null)} />
    </div>
  );
}

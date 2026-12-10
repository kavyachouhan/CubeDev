"use client";

import { Card } from "@/components/ui/Card";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { FIELD_TYPE_LABELS, type FeedbackField } from "@/lib/feedback/types";
import type { FieldResult } from "@/lib/feedback/analytics";
import { formatDate } from "./shared";

function Bar({ label, count, total }: { label: string; count: number; total: number }) {
  const pct = total ? Math.round((count / total) * 100) : 0;
  return (
    <div className="grid grid-cols-[minmax(0,8rem)_1fr_auto] items-center gap-3">
      <span className="text-sm text-(--text-secondary) font-inter truncate" title={label}>
        {label}
      </span>
      <ProgressBar value={count} max={Math.max(total, 1)} size="sm" label={`${label}: ${count}`} />
      <span className="text-sm font-mono text-(--text-primary) w-16 text-right">
        {count} <span className="text-(--text-muted)">{pct}%</span>
      </span>
    </div>
  );
}

/** One field's aggregated answers, rendered by result kind. */
export function FieldResultCard({
  field,
  result,
  totalResponses,
}: {
  field: FeedbackField;
  result: FieldResult;
  totalResponses: number;
}) {
  return (
    <Card variant="nested" className="min-w-0">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <h4 className="type-card-title">{field.label}</h4>
          <p className="type-caption">
            {FIELD_TYPE_LABELS[field.type]} · {result.answered} of {totalResponses} answered
          </p>
        </div>
        {result.kind === "numeric" && result.average !== null && (
          <div className="text-right shrink-0">
            <div className="text-2xl font-mono text-(--primary)">{result.average.toFixed(2)}</div>
            <div className="type-caption">average</div>
          </div>
        )}
      </div>

      {result.answered === 0 && <p className="type-caption">No answers yet.</p>}

      {result.kind === "numeric" && result.answered > 0 && (
        <div className="space-y-1.5">
          {result.distribution
            .map((count, i) => ({ value: result.min + i, count }))
            .reverse()
            .map(({ value, count }) => (
              <Bar key={value} label={field.type === "rating" ? `${value} ★` : String(value)} count={count} total={result.answered} />
            ))}
          {result.nps && (
            <div className="mt-3 pt-3 border-t border-(--border) flex flex-wrap gap-x-6 gap-y-1 text-sm font-inter">
              <span className="text-(--text-primary)">
                NPS <strong className="font-mono">{result.nps.score}</strong>
              </span>
              <span className="text-(--success)">Promoters {result.nps.promoters}</span>
              <span className="text-(--text-secondary)">Passives {result.nps.passives}</span>
              <span className="text-(--error)">Detractors {result.nps.detractors}</span>
            </div>
          )}
        </div>
      )}

      {result.kind === "choice" && result.answered > 0 && (
        <div className="space-y-1.5">
          {[...result.counts]
            .sort((a, b) => b.count - a.count)
            .map((c) => (
              <Bar key={c.value} label={c.label} count={c.count} total={result.answered} />
            ))}
          {result.other > 0 && <Bar label="Removed options" count={result.other} total={result.answered} />}
        </div>
      )}

      {result.kind === "boolean" && result.answered > 0 && (
        <div className="space-y-1.5">
          <Bar label="Yes" count={result.yes} total={result.answered} />
          <Bar label="No" count={result.no} total={result.answered} />
        </div>
      )}

      {result.kind === "text" && result.answered > 0 && (
        <ul className="space-y-2 max-h-72 overflow-y-auto overscroll-contain pr-1">
          {result.samples.map((s, i) => (
            <li key={i} className="p-3 rounded-(--radius-control) bg-(--surface-elevated) border border-(--border)">
              <p className="text-sm text-(--text-primary) font-inter whitespace-pre-wrap break-words">{s.text}</p>
              <p className="type-caption mt-1">{formatDate(s.createdAt)}</p>
            </li>
          ))}
          {result.answered > result.samples.length && (
            <li className="type-caption">
              Showing the {result.samples.length} most recent. Export for all answers.
            </li>
          )}
        </ul>
      )}
    </Card>
  );
}

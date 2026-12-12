import type { ReactNode } from "react";
import { Badge, Card, ProgressBar, ProgressLabel } from "@/components/ui";
import type { SetCounts } from "./SetProgressCard";

interface SetSummaryCardProps {
  counts: SetCounts;
  /** e.g. "Focus"; omit when the set isn't the learning focus. */
  focusLabel?: string;
  /** Buttons. They share a full-width row on phones and sit to the right from `md`. */
  actions?: ReactNode;
}

/** Progress at the top of a set page, predefined or custom. */
export default function SetSummaryCard({ counts, focusLabel, actions }: SetSummaryCardProps) {
  return (
    <Card variant="static">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:gap-8">
        <div className="min-w-0 flex-1">
          <ProgressLabel value={`${counts.started} / ${counts.total}`}>Learned</ProgressLabel>
          <ProgressBar
            value={counts.started}
            max={Math.max(1, counts.total)}
            label={`${counts.started} of ${counts.total} learned`}
          />
          <div className="flex flex-wrap items-center gap-2 mt-3">
            {focusLabel && (
              <Badge tone="primary" variant="solid">
                {focusLabel}
              </Badge>
            )}
            {counts.due > 0 && <Badge tone="warning">{counts.due} due</Badge>}
            <Badge tone="success">{counts.mastered} mastered</Badge>
          </div>
        </div>
        {actions && (
          <div className="flex gap-2 *:flex-1 md:shrink-0 md:*:flex-none">{actions}</div>
        )}
      </div>
    </Card>
  );
}

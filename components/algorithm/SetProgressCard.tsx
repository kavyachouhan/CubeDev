import type { ReactNode } from "react";
import Link from "next/link";
import { Badge, Card, ProgressBar, ProgressLabel } from "@/components/ui";

export interface SetCounts {
  total: number;
  started: number;
  mastered: number;
  due: number;
}

interface SetProgressCardProps {
  name: string;
  description?: string;
  href: string;
  counts: SetCounts;
  isFocus?: boolean;
  badges?: ReactNode;
  /** Buttons along the bottom. They sit above the card-wide link. */
  actions?: ReactNode;
}

/** One algorithm set, predefined or the user's own, with the same progress numbers. */
export default function SetProgressCard({
  name,
  description,
  href,
  counts,
  isFocus,
  badges,
  actions,
}: SetProgressCardProps) {
  return (
    <Card selected={isFocus} className="relative h-full flex flex-col">
      <div className="flex items-start justify-between gap-3">
        <h3 className="type-card-title min-w-0 truncate">
          <Link
            href={href}
            className="after:absolute after:inset-0 after:rounded-(--radius-card) focus-visible:outline-hidden focus-visible:after:outline-2 focus-visible:after:outline-(--focus-ring)"
          >
            {name}
          </Link>
        </h3>
        <div className="flex flex-wrap justify-end gap-1.5 shrink-0">
          {isFocus && <Badge tone="primary" variant="solid">Focus</Badge>}
          {counts.due > 0 && <Badge tone="warning">{counts.due} due</Badge>}
          {badges}
        </div>
      </div>
      {description && <p className="type-caption mt-1 line-clamp-2">{description}</p>}

      <div className="mt-auto pt-4">
        <ProgressLabel value={`${counts.started} / ${counts.total}`}>Learned</ProgressLabel>
        <ProgressBar
          value={counts.started}
          max={Math.max(1, counts.total)}
          label={`${name}: ${counts.started} of ${counts.total} learned`}
        />
        <p className="type-caption mt-2">
          {counts.total === 0
            ? "No algorithms yet"
            : counts.started === 0
              ? "Not started"
              : `${counts.mastered} mastered`}
        </p>
        {actions && <div className="relative mt-4 flex items-center gap-2">{actions}</div>}
      </div>
    </Card>
  );
}

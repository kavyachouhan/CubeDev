import type { ReactNode } from "react";
import Link from "next/link";
import { CardIcon, cardClasses } from "@/components/ui";

interface PracticeModeCardProps {
  icon: ReactNode;
  title: string;
  count: number;
  /** What the session contains, or why there isn't one. */
  detail: string;
  /** Omit when there is nothing to practise. */
  href?: string;
}

export default function PracticeModeCard({
  icon,
  title,
  count,
  detail,
  href,
}: PracticeModeCardProps) {
  const content = (
    <div className="flex items-start gap-3">
      <CardIcon tone={href ? "primary" : "neutral"}>{icon}</CardIcon>
      <div className="min-w-0 flex-1">
        <h3 className="type-card-title">{title}</h3>
        <p className="type-caption mt-1">{detail}</p>
      </div>
      <span
        className={`text-2xl font-bold font-inter ${href ? "text-(--primary)" : "text-(--text-muted)"}`}
      >
        {count}
      </span>
    </div>
  );
  return href ? (
    <Link href={href} className={cardClasses({ variant: "interactive", className: "block" })}>
      {content}
    </Link>
  ) : (
    <div className={cardClasses({ variant: "static" })}>{content}</div>
  );
}

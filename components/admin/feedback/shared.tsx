"use client";

import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { LIFECYCLE_LABELS } from "@/lib/feedback/lifecycle";
import type { DisplayMode, FormLifecycle } from "@/lib/feedback/types";

const LIFECYCLE_TONE: Record<FormLifecycle, BadgeTone> = {
  active: "success",
  scheduled: "info",
  draft: "neutral",
  expired: "warning",
  inactive: "neutral",
};

export function LifecycleBadge({ lifecycle }: { lifecycle: FormLifecycle }) {
  return (
    <Badge tone={LIFECYCLE_TONE[lifecycle]} size="sm">
      {LIFECYCLE_LABELS[lifecycle]}
    </Badge>
  );
}

export const MODE_LABELS: Record<DisplayMode, string> = {
  prompt: "Auto prompt",
  passive: "On request",
  both: "Prompt + on request",
};

export const REVIEW_STATUS_TONE: Record<string, BadgeTone> = {
  new: "primary",
  reviewed: "success",
  archived: "neutral",
};

export function formatDate(ms: number | undefined) {
  if (!ms) return "—";
  return new Date(ms).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function formatDateTime(ms: number) {
  return new Date(ms).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Pulls the readable message out of a Convex error. */
export function convexErrorMessage(error: unknown, fallback = "Something went wrong"): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.match(/Uncaught Error:\s*(.+?)(?:\n|$)/)?.[1] ?? fallback;
}

"use client";

import { CloudAlert, CloudUpload } from "lucide-react";
import { Spinner } from "@/components/ui/Spinner";
import { Tooltip } from "@/components/ui/Tooltip";
import { cx } from "@/lib/cx";

export type SolveSyncState = "pending" | "syncing" | "failed";

const LABEL: Record<SolveSyncState, string> = {
  pending: "Saved on this device. Syncs when you're back online",
  syncing: "Syncing",
  failed: "Couldn't sync. Open sync status to see why",
};

/** The words for a solve's sync state, for aria-labels. */
export function solveSyncLabel(state: SolveSyncState | undefined): string {
  return state ? LABEL[state] : "";
}

/**
 * Marks a solve that the server doesn't have yet. Renders nothing for a
 * synced solve, so lists look exactly as before when everything is online.
 */
export function SolveSyncMark({
  state,
  className,
  withTooltip = true,
}: {
  state: SolveSyncState | undefined;
  className?: string;
  /** Off inside controls whose own label already says it. */
  withTooltip?: boolean;
}) {
  if (!state) return null;
  const icon =
    state === "syncing" ? (
      <Spinner size="xs" />
    ) : state === "failed" ? (
      <CloudAlert className="w-3.5 h-3.5" aria-hidden />
    ) : (
      <CloudUpload className="w-3.5 h-3.5" aria-hidden />
    );
  const mark = (
    <span
      className={cx(
        "inline-flex items-center shrink-0",
        state === "failed" ? "text-(--error)" : "text-(--text-muted)",
        className,
      )}
    >
      {icon}
      <span className="sr-only">{LABEL[state]}</span>
    </span>
  );
  return withTooltip ? <Tooltip content={LABEL[state]}>{mark}</Tooltip> : mark;
}

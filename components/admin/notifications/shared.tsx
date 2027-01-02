"use client";

import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { AUDIENCE_LABELS, type BroadcastStatus } from "@/lib/notifications/types";

export type Broadcast = FunctionReturnType<typeof api.adminBroadcasts.list>[number];
export type Audience = Broadcast["audience"];
export type Person = Broadcast["people"][number];

const STATUS: Record<BroadcastStatus, { label: string; tone: BadgeTone }> = {
  draft: { label: "Draft", tone: "neutral" },
  scheduled: { label: "Scheduled", tone: "info" },
  sending: { label: "Sending", tone: "warning" },
  sent: { label: "Sent", tone: "success" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export function StatusBadge({ status }: { status: BroadcastStatus }) {
  return (
    <Badge size="sm" tone={STATUS[status].tone}>
      {STATUS[status].label}
    </Badge>
  );
}

/** "Everyone", "Coach users", or the first name and how many more. */
export function audienceLabel({ audience, people }: Pick<Broadcast, "audience" | "people">): string {
  if (audience.kind !== "people") return AUDIENCE_LABELS[audience.kind].label;
  const count = audience.userIds.length;
  if (people.length === 0) return count === 1 ? "1 person" : `${count} people`;
  return count > 1 ? `${people[0].name} +${count - 1}` : people[0].name;
}

export const broadcastHref = (id: string) => `/admin/notifications/broadcasts/${id}`;
export const NEW_BROADCAST_HREF = broadcastHref("new");

/** Starting points for messages that are sent again and again. */
export const TEMPLATES = [
  {
    name: "New challenge",
    title: "New challenge room",
    body: "A new challenge room is open. Join and compete with other cubers.",
    url: "/cube-lab/challenges",
  },
  {
    name: "Challenge ending",
    title: "Challenge ending soon",
    body: "A challenge room is about to close. Finish your solves before it does.",
    url: "/cube-lab/challenges",
  },
  {
    name: "Weekly challenge",
    title: "The weekly challenge is live",
    body: "This week's challenge is open. Can you beat the field?",
    url: "/cube-lab/challenges",
  },
] as const;

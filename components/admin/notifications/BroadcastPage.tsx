"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { SkeletonCard } from "@/components/ui/Skeleton";
import { BroadcastEditor } from "./BroadcastEditor";
import { BroadcastResults } from "./BroadcastResults";

/** One broadcast: the editor while it is a draft, its progress afterwards. */
export function BroadcastPage({ id }: { id: string | null }) {
  const broadcast = useQuery(api.adminBroadcasts.get, id ? { broadcastId: id } : "skip");

  if (id === null) return <BroadcastEditor broadcast={null} />;
  if (broadcast === undefined) {
    return (
      <div className="min-h-full p-4 sm:p-6 lg:p-8 space-y-4">
        <SkeletonCard lines={2} />
        <SkeletonCard lines={8} />
      </div>
    );
  }
  if (broadcast === null) {
    return (
      <div className="min-h-full p-4 sm:p-6 lg:p-8">
        <Card variant="static">
          <EmptyState title="Broadcast not found" description="It may have been deleted." />
        </Card>
      </div>
    );
  }
  return broadcast.status === "draft" ? (
    <BroadcastEditor broadcast={broadcast} />
  ) : (
    <BroadcastResults broadcast={broadcast} />
  );
}

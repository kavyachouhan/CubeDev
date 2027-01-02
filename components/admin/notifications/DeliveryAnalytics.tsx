"use client";

import { useQuery } from "convex/react";
import { BellOff, CalendarClock, MonitorSmartphone } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ProgressBar, ProgressLabel } from "@/components/ui/ProgressBar";
import { SkeletonCard, SkeletonStats } from "@/components/ui/Skeleton";
import { StatTile } from "@/components/ui/StatTile";
import { kindLabel } from "@/lib/notifications/types";
import { formatDateTime } from "../feedback/shared";
import { DeliveryLog } from "./DeliveryLog";
import { DeliveryTrendChart } from "./DeliveryTrendChart";

const RECENT_RUNS = 6;

/** Shares of a total, largest first. */
function Breakdown({ counts }: { counts: Record<string, number> }) {
  const entries = Object.entries(counts).sort(([, a], [, b]) => b - a);
  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  return (
    <ul className="space-y-4">
      {entries.map(([name, count]) => (
        <li key={name}>
          <ProgressLabel value={count.toLocaleString()}>{name}</ProgressLabel>
          <ProgressBar
            size="sm"
            value={count}
            max={total}
            label={`${name}: ${count} of ${total}`}
          />
        </li>
      ))}
    </ul>
  );
}

/** How notifications did over the last 30 days. */
export function DeliveryAnalytics() {
  const analytics = useQuery(api.adminNotifications.getNotificationAnalytics);
  const runs = useQuery(api.adminNotifications.getReminderRunMetricsLogs, { limit: RECENT_RUNS });

  if (!analytics || !runs) {
    return (
      <div className="space-y-4 md:space-y-6">
        <SkeletonStats />
        <SkeletonCard lines={6} />
      </div>
    );
  }

  const { summary, subscriptions, typeDistribution } = analytics;
  const byKind = Object.fromEntries(
    Object.entries(typeDistribution).map(([kind, count]) => [kindLabel(kind), count]),
  );

  return (
    <div className="space-y-4 md:space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile
          mono={false}
          label="Sent, 30 days"
          value={`${summary.total.toLocaleString()}${analytics.truncated ? "+" : ""}`}
          hint={`to ${analytics.uniqueUsers.toLocaleString()} ${analytics.uniqueUsers === 1 ? "user" : "users"}`}
        />
        <StatTile
          mono={false}
          label="Delivered"
          value={summary.total > 0 ? `${summary.deliveryRate}%` : "–"}
          hint={`${summary.failed.toLocaleString()} failed`}
        />
        <StatTile
          mono={false}
          label="Opened"
          value={summary.delivered > 0 ? `${summary.clickThroughRate}%` : "–"}
          hint={`${summary.clicked.toLocaleString()} of ${summary.delivered.toLocaleString()}`}
        />
        <StatTile
          mono={false}
          label="Active devices"
          value={subscriptions.active.toLocaleString()}
          hint={`${subscriptions.inactive.toLocaleString()} inactive`}
        />
      </div>

      <div className="grid gap-4 md:gap-6 lg:grid-cols-2">
        <Card variant="static">
          <CardHeader as="h2" title="Last 7 days" />
          <DeliveryTrendChart days={analytics.dailyTrend} />
        </Card>
        <Card variant="static">
          <CardHeader as="h2" title="By type" />
          {summary.total === 0 ? (
            <EmptyState icon={<BellOff />} title="Nothing sent yet" />
          ) : (
            <Breakdown counts={byKind} />
          )}
        </Card>
        <Card variant="static">
          <CardHeader as="h2" title="Reminders" />
          {runs.length === 0 ? (
            <EmptyState
              icon={<CalendarClock />}
              title="No reminders yet"
              description="They show up here once someone's reminder time comes around."
            />
          ) : (
            <ul className="divide-y divide-(--border)">
              {runs.map((run) => (
                <li
                  key={run._id}
                  className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                >
                  <span className="type-label">{formatDateTime(run.runAt)}</span>
                  <span className="type-caption whitespace-nowrap">
                    {run.sent} sent of {run.eligible} due
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card variant="static">
          <CardHeader as="h2" title="Devices" />
          {subscriptions.active === 0 ? (
            <EmptyState icon={<MonitorSmartphone />} title="No active devices" />
          ) : (
            <Breakdown counts={subscriptions.byDevice} />
          )}
        </Card>
      </div>

      <DeliveryLog />
    </div>
  );
}

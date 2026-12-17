"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarClock, Brain, GraduationCap, Users } from "lucide-react";
import { api } from "@/convex/_generated/api";
import {
  Button,
  Card,
  CardHeader,
  EmptyState,
  ProgressBar,
  ProgressLabel,
  SkeletonStats,
  StatTile,
} from "@/components/ui";
import { ADMIN_CACHE_KEYS, ADMIN_CACHE_TTLS } from "@/lib/admin-cache";
import { CHART_AXIS, CHART_TOOLTIP } from "@/lib/chart-theme";
import { useCachedQuery } from "@/lib/hooks/useAdminCache";
import type { OpenCase } from "./AdminAlgorithms";

const MODE_LABELS: Record<string, string> = {
  due: "Due for Review",
  learn: "Learn New",
  weak: "Weak Algorithms",
  revision: "Full Revision",
  custom: "Custom Practice",
};

const shortDate = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** How learning is going across the site, and which cases people struggle with. */
export function AlgorithmAnalytics({ onOpenCase }: { onOpenCase: OpenCase }) {
  const { data } = useCachedQuery(
    api.adminAlgorithms.getAnalytics,
    {},
    { cacheKey: ADMIN_CACHE_KEYS.algorithmAnalytics, ttl: ADMIN_CACHE_TTLS.algorithms },
  );

  if (!data) return <SkeletonStats count={4} />;

  const weekly = data.weeklyStarts.map((week) => ({
    label: shortDate(week.endsAt),
    started: week.count,
  }));
  const modeTotal = data.sessionsByMode.reduce((sum, mode) => sum + mode.count, 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile
          mono={false}
          icon={<Users aria-hidden />}
          label="Learners"
          value={data.learners.toLocaleString()}
          hint={`${data.activeThisWeek} active this week`}
        />
        <StatTile
          mono={false}
          icon={<GraduationCap aria-hidden />}
          label="Algorithms started"
          value={data.started.toLocaleString()}
          hint={`${data.sessionsThisWeek} practice sessions this week`}
        />
        <StatTile
          mono={false}
          icon={<Brain aria-hidden />}
          label="Recall, 30 days"
          value={data.recall ? `${Math.round(data.recall.rate * 100)}%` : "–"}
          hint={
            data.recall
              ? `${data.recall.reviews.toLocaleString()} scheduled reviews; 90% is the target`
              : "No scheduled reviews yet"
          }
        />
        <StatTile
          mono={false}
          icon={<CalendarClock aria-hidden />}
          label="Reviews due now"
          value={data.dueNow.toLocaleString()}
          hint="Across all learners"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card variant="nested">
          <CardHeader title="Algorithms started" description="Per week, last 12 weeks" />
          <div
            className="h-52"
            role="img"
            aria-label={`Algorithms started per week: ${weekly.map((w) => `${w.label} ${w.started}`).join(", ")}`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weekly} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.6} />
                <XAxis dataKey="label" interval="preserveStartEnd" minTickGap={16} {...CHART_AXIS} />
                <YAxis allowDecimals={false} axisLine={false} {...CHART_AXIS} />
                <Tooltip
                  cursor={{ fill: "var(--primary)", fillOpacity: 0.08 }}
                  {...CHART_TOOLTIP}
                />
                <Bar
                  dataKey="started"
                  name="Started"
                  fill="var(--primary)"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={24}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card variant="nested">
          <CardHeader
            title="Most forgotten cases"
            description={`Share of learners who forgot it after learning it. Needs ${data.minLearnersToRank} learners.`}
          />
          {data.forgotten.length === 0 ? (
            <EmptyState
              title="Nothing stands out yet"
              description="Cases appear here once enough people have learned and forgotten them."
            />
          ) : (
            <ul className="divide-y divide-(--border)">
              {data.forgotten.map((item) => (
                <li key={item.caseId} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="type-label truncate">
                      {item.caseName}{" "}
                      <span className="text-(--text-muted) font-normal">{item.setName}</span>
                    </p>
                    <p className="type-caption">
                      {item.forgot} of {item.learners} learners
                    </p>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => onOpenCase(item)}>
                    Open
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card variant="nested">
          <CardHeader title="Learning stages" description="All started algorithms" />
          <div className="space-y-4">
            {(
              [
                ["Learning", data.stages.learning, "warning"],
                ["Reviewing", data.stages.reviewing, "primary"],
                ["Mastered", data.stages.mastered, "success"],
              ] as const
            ).map(([label, value, tone]) => (
              <div key={label}>
                <ProgressLabel value={value.toLocaleString()}>{label}</ProgressLabel>
                <ProgressBar
                  tone={tone}
                  value={value}
                  max={Math.max(1, data.started)}
                  label={`${label}: ${value} of ${data.started}`}
                />
              </div>
            ))}
          </div>
        </Card>

        <Card variant="nested">
          <CardHeader title="Practice by mode" description="Sessions in the last 30 days" />
          {modeTotal === 0 ? (
            <EmptyState title="No sessions in the last 30 days" />
          ) : (
            <div className="space-y-4">
              {data.sessionsByMode.map(({ mode, count }) => (
                <div key={mode}>
                  <ProgressLabel value={count.toLocaleString()}>
                    {MODE_LABELS[mode] ?? mode}
                  </ProgressLabel>
                  <ProgressBar
                    value={count}
                    max={modeTotal}
                    label={`${MODE_LABELS[mode] ?? mode}: ${count} of ${modeTotal} sessions`}
                  />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {data.popularSets.length > 0 && (
        <p className="type-caption">
          Most learned sets:{" "}
          {data.popularSets.map((set) => `${set.name} (${set.learners})`).join(", ")}
        </p>
      )}
    </div>
  );
}

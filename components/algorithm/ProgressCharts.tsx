"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { DAY_MS, dueInDays, type TrainerDay } from "@/lib/algorithms/day";
import { CHART_AXIS, CHART_TOOLTIP } from "@/lib/chart-theme";

const WEEKS = 12;

const shortDate = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** Screen readers get the numbers; the plot is decorative to them. */
function DataTable({ columns, rows }: { columns: string[]; rows: Array<Array<string | number>> }) {
  return (
    <table className="sr-only">
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column} scope="col">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row[0]}>
            {row.map((cell, index) => (
              <td key={columns[index]}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Reviews falling on each of the coming days. */
export function ReviewForecastChart({ forecast, day }: { forecast: number[]; day: TrainerDay }) {
  const data = forecast.map((reviews, index) => ({
    label: index === 0 ? "Today" : shortDate(dueInDays(day, index)),
    reviews,
  }));
  return (
    <>
      <div className="h-56" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.6} />
            <XAxis dataKey="label" interval="preserveStartEnd" minTickGap={16} {...CHART_AXIS} />
            <YAxis allowDecimals={false} axisLine={false} {...CHART_AXIS} />
            <Tooltip cursor={{ fill: "var(--primary)", fillOpacity: 0.08 }} {...CHART_TOOLTIP} />
            <Bar
              dataKey="reviews"
              name="Reviews"
              fill="var(--primary)"
              radius={[4, 4, 0, 0]}
              maxBarSize={24}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <DataTable columns={["Day", "Reviews"]} rows={data.map((d) => [d.label, d.reviews])} />
    </>
  );
}

interface LearningChartProps {
  milestones: Array<{ learnedAt: number; masteredAt: number | null }>;
  day: TrainerDay;
}

/**
 * Running totals by week. Learned is neutral and mastered is the brand color,
 * because the success and primary greens are the same in the green scheme.
 */
export function LearningChart({ milestones, day }: LearningChartProps) {
  const data = Array.from({ length: WEEKS }, (_, index) => {
    const weeksAgo = WEEKS - 1 - index;
    const until = day.end - weeksAgo * 7 * DAY_MS;
    return {
      label: weeksAgo === 0 ? "Today" : shortDate(until - 1),
      learned: milestones.filter((m) => m.learnedAt < until).length,
      mastered: milestones.filter((m) => m.masteredAt !== null && m.masteredAt < until).length,
    };
  });
  return (
    <>
      <div className="flex gap-4 mb-2" aria-hidden>
        <span className="type-caption inline-flex items-center gap-1.5">
          <span className="w-4 h-0.5 rounded-full bg-(--text-muted)" />
          Learned
        </span>
        <span className="type-caption inline-flex items-center gap-1.5">
          <span className="w-4 h-0.5 rounded-full bg-(--primary)" />
          Mastered
        </span>
      </div>
      <div className="h-56" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.6} />
            <XAxis dataKey="label" interval="preserveStartEnd" minTickGap={24} {...CHART_AXIS} />
            <YAxis allowDecimals={false} axisLine={false} {...CHART_AXIS} />
            <Tooltip cursor={{ stroke: "var(--border-hover)" }} {...CHART_TOOLTIP} />
            <Line
              dataKey="learned"
              name="Learned"
              stroke="var(--text-muted)"
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, stroke: "var(--surface)", strokeWidth: 2 }}
              isAnimationActive={false}
            />
            <Line
              dataKey="mastered"
              name="Mastered"
              stroke="var(--primary)"
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, stroke: "var(--surface)", strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <DataTable
        columns={["Week ending", "Learned", "Mastered"]}
        rows={data.map((d) => [d.label, d.learned, d.mastered])}
      />
    </>
  );
}

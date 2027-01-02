"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CHART_AXIS, CHART_TOOLTIP } from "@/lib/chart-theme";

interface DeliveryTrendChartProps {
  days: Array<{ date: string; sent: number; failed: number }>;
}

/** Delivered and failed pushes per day, stacked. */
export function DeliveryTrendChart({ days }: DeliveryTrendChartProps) {
  return (
    <>
      <div className="flex gap-4 mb-2" aria-hidden>
        <span className="type-caption inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-(--primary)" />
          Delivered
        </span>
        <span className="type-caption inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-(--error)" />
          Failed
        </span>
      </div>
      <div className="h-56" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={days} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.6} />
            <XAxis dataKey="date" {...CHART_AXIS} />
            <YAxis allowDecimals={false} axisLine={false} {...CHART_AXIS} />
            <Tooltip cursor={{ fill: "var(--primary)", fillOpacity: 0.08 }} {...CHART_TOOLTIP} />
            <Bar
              dataKey="sent"
              name="Delivered"
              stackId="pushes"
              fill="var(--primary)"
              maxBarSize={32}
              isAnimationActive={false}
            />
            <Bar
              dataKey="failed"
              name="Failed"
              stackId="pushes"
              fill="var(--error)"
              radius={[4, 4, 0, 0]}
              maxBarSize={32}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Delivered</th>
            <th scope="col">Failed</th>
          </tr>
        </thead>
        <tbody>
          {days.map((day) => (
            <tr key={day.date}>
              <td>{day.date}</td>
              <td>{day.sent}</td>
              <td>{day.failed}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

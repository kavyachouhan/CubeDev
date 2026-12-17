"use client";

import { ActivityHeatmap } from "@/components/ui/ActivityHeatmap";

interface SolveHeatmapProps {
  heatmapData?: Array<{ date: string; count: number }>;
}

const UNIT = { one: "solve", many: "solves" };
const NO_DATA: Array<{ date: string; count: number }> = [];

export default function SolveHeatmap({ heatmapData = NO_DATA }: SolveHeatmapProps) {
  return (
    <ActivityHeatmap
      title="Solve Activity"
      data={heatmapData}
      // getSolveHeatmapData groups solves by UTC day, so the calendar ends on one.
      today={new Date().toISOString().slice(0, 10)}
      unit={UNIT}
      storageKey="cubelab-solve-heatmap-expanded"
    />
  );
}

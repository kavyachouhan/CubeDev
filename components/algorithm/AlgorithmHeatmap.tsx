"use client";

import { ActivityHeatmap } from "@/components/ui";

interface AlgorithmHeatmapProps {
  activity: Array<{ date: string; count: number }>;
  today: string;
}

const UNIT = { one: "answer", many: "answers" };

export default function AlgorithmHeatmap({ activity, today }: AlgorithmHeatmapProps) {
  return (
    <ActivityHeatmap
      title="Practice Activity"
      data={activity}
      today={today}
      unit={UNIT}
      storageKey="cubelab-algorithm-heatmap-expanded"
    />
  );
}

"use client";

import { TodayView, TrainerShell } from "@/components/algorithm";

export default function AlgorithmTrainerPage() {
  return (
    <TrainerShell section="today">
      <TodayView />
    </TrainerShell>
  );
}

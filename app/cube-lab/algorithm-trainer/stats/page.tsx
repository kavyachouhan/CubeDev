"use client";

import { ProgressView, TrainerShell } from "@/components/algorithm";

export default function AlgorithmProgressPage() {
  return (
    <TrainerShell section="progress">
      <ProgressView />
    </TrainerShell>
  );
}

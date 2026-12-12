"use client";

import { Suspense } from "react";
import { PracticeSkeleton, PracticeView, TrainerShell } from "@/components/algorithm";

export default function PracticePage() {
  return (
    <TrainerShell>
      <Suspense fallback={<PracticeSkeleton />}>
        <PracticeView />
      </Suspense>
    </TrainerShell>
  );
}

"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { CaseSkeleton, CaseView, TrainerShell } from "@/components/algorithm";

export default function AlgorithmCasePage() {
  const { caseSlug } = useParams<{ caseSlug: string }>();
  return (
    <TrainerShell>
      <Suspense fallback={<CaseSkeleton />}>
        <CaseView key={caseSlug} slug={caseSlug} />
      </Suspense>
    </TrainerShell>
  );
}

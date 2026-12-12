"use client";

import { Suspense } from "react";
import { useParams } from "next/navigation";
import { SetSkeleton, SetView, TrainerShell } from "@/components/algorithm";

export default function AlgorithmSetPage() {
  const { setSlug } = useParams<{ setSlug: string }>();
  return (
    <TrainerShell isPublic>
      <Suspense fallback={<SetSkeleton />}>
        <SetView key={setSlug} slug={setSlug} />
      </Suspense>
    </TrainerShell>
  );
}

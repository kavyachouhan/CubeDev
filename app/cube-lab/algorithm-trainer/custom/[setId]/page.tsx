"use client";

import { useParams } from "next/navigation";
import { CustomSetView, TrainerShell } from "@/components/algorithm";

export default function CustomSetPage() {
  const { setId } = useParams<{ setId: string }>();
  return (
    <TrainerShell>
      <CustomSetView key={setId} setId={setId} />
    </TrainerShell>
  );
}

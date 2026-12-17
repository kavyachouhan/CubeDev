"use client";

import { LibraryView, TrainerShell } from "@/components/algorithm";

export default function AlgorithmLibraryPage() {
  return (
    <TrainerShell section="library">
      <LibraryView />
    </TrainerShell>
  );
}

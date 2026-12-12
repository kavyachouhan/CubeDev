import { Badge, type BadgeTone } from "@/components/ui";
import type { Stage } from "@/lib/algorithms/srs";

const STAGES: Record<Stage, { label: string; tone: BadgeTone }> = {
  new: { label: "New", tone: "neutral" },
  learning: { label: "Learning", tone: "warning" },
  reviewing: { label: "Reviewing", tone: "primary" },
  mastered: { label: "Mastered", tone: "success" },
};

/** Where an algorithm is in the learning journey. */
export default function StageBadge({ stage }: { stage: Stage }) {
  return <Badge tone={STAGES[stage].tone}>{STAGES[stage].label}</Badge>;
}

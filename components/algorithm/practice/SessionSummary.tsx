"use client";

import type { ReactNode } from "react";
import { useQuery } from "convex/react";
import { CheckCircle2 } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { ButtonLink, Card, CardIcon, Skeleton, StatTile } from "@/components/ui";
import { useTrainerDay } from "@/lib/hooks/useTrainerDay";
import RecommendationCard from "../RecommendationCard";

interface SessionSummaryProps {
  practised: number;
  remembered: number;
  saving: boolean;
  undo: ReactNode;
}

/** What happened, and the next step given what is left today. */
export default function SessionSummary({
  practised,
  remembered,
  saving,
  undo,
}: SessionSummaryProps) {
  const today = useQuery(api.trainerViews.getToday, { day: useTrainerDay() });

  return (
    <div className="max-w-2xl mx-auto space-y-4 md:space-y-6">
      <Card variant="static" className="text-center">
        <CardIcon tone="success" className="mx-auto mb-3 w-12 h-12 [&_svg]:w-6 [&_svg]:h-6">
          <CheckCircle2 aria-hidden />
        </CardIcon>
        <h2 className="type-section-title">Session complete</h2>
        <p className="type-caption mt-1" role="status">
          {saving ? "Saving your last answers…" : "Your next reviews are scheduled."}
        </p>
        {practised > 0 && (
          <div className="grid grid-cols-2 gap-3 mt-5 text-left">
            <StatTile mono={false} label="Practised" value={practised} />
            <StatTile
              mono={false}
              label="Remembered first time"
              value={`${Math.round((remembered / practised) * 100)}%`}
              hint={`${remembered} of ${practised}`}
            />
          </div>
        )}
        <div className="mt-5 flex flex-col-reverse sm:flex-row sm:justify-center gap-2">
          {undo}
          <ButtonLink href="/cube-lab/algorithm-trainer" variant="secondary">
            Back to Today
          </ButtonLink>
        </div>
      </Card>
      {/* Until the answers are saved the recommendation would be out of date. */}
      {today && !saving ? (
        <RecommendationCard recommendation={today.recommendation} />
      ) : (
        <Skeleton className="h-28" radius="card" />
      )}
    </div>
  );
}

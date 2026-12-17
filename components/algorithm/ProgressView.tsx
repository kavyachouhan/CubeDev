"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { BarChart3, CheckCircle2, Flame } from "lucide-react";
import { api } from "@/convex/_generated/api";
import {
  Badge,
  ButtonLink,
  Card,
  CardHeader,
  EmptyState,
  PageHeader,
  ProgressBar,
  ProgressLabel,
  StatTile,
} from "@/components/ui";
import { practiceHref } from "@/lib/algorithms/practice-url";
import { useTrainerDay } from "@/lib/hooks/useTrainerDay";
import AlgorithmHeatmap from "./AlgorithmHeatmap";
import { LearningChart, ReviewForecastChart } from "./ProgressCharts";
import RecommendationCard from "./RecommendationCard";
import { ProgressSkeleton } from "./TrainerSkeletons";

/** What is slipping, what is coming up, and how learning is going. */
export default function ProgressView() {
  const day = useTrainerDay();
  const progress = useQuery(api.trainerViews.getProgress, { day });

  if (!progress) return <ProgressSkeleton />;

  const header = (
    <PageHeader
      title="Progress"
      description="What you know, what's slipping and what's coming up."
      className="mb-0"
    />
  );

  if (progress.learned === 0 && progress.activity.length === 0) {
    return (
      <div className="space-y-4 md:space-y-6">
        {header}
        <Card variant="static">
          <EmptyState
            size="page"
            icon={<BarChart3 />}
            title="No progress yet"
            description="Learn your first algorithm and it'll show up here."
            action={<ButtonLink href={practiceHref({ mode: "learn" })}>Start learning</ButtonLink>}
          />
        </Card>
      </div>
    );
  }

  const { recall, streak } = progress;

  return (
    <div className="space-y-4 md:space-y-6">
      {header}
      <RecommendationCard recommendation={progress.recommendation} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile mono={false} label="Learned" value={progress.learned} />
        <StatTile
          mono={false}
          label="Mastered"
          value={progress.mastered}
          hint={
            progress.learned > 0
              ? `${Math.round((progress.mastered / progress.learned) * 100)}% of learned`
              : undefined
          }
        />
        <StatTile
          mono={false}
          label="Recall, 30 days"
          value={recall ? `${Math.round(recall.rate * 100)}%` : "–"}
          hint={
            recall
              ? `${recall.reviews} scheduled review${recall.reviews === 1 ? "" : "s"}; 90% is the target`
              : "After your first scheduled reviews"
          }
        />
        <StatTile
          mono={false}
          label="Streak"
          icon={<Flame aria-hidden />}
          value={`${streak.current} ${streak.current === 1 ? "day" : "days"}`}
          hint={`Best: ${streak.longest}`}
        />
      </div>

      <div className="grid gap-4 md:gap-6 lg:grid-cols-2">
        <Card variant="static">
          <CardHeader
            as="h2"
            title="Weakest algorithms"
            actions={
              progress.weakTotal > 0 ? (
                <ButtonLink size="sm" variant="secondary" href={practiceHref({ mode: "weak" })}>
                  Practise {progress.weakTotal}
                </ButtonLink>
              ) : undefined
            }
          />
          {progress.weakest.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 />}
              title="Nothing is slipping"
              description="Algorithms you keep missing, or are slow to recognise, will be listed here."
            />
          ) : (
            <ul className="divide-y divide-(--border)">
              {progress.weakest.map((item) => (
                <li key={item.key} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <Link
                      href={item.href}
                      className="type-label hover:text-(--primary) transition-colors"
                    >
                      {item.name}
                    </Link>
                    <p className="type-caption">
                      {item.reason}
                      {item.stuck && ". Try another algorithm"}
                    </p>
                  </div>
                  <Badge>{item.setName}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card variant="static">
          <CardHeader
            as="h2"
            title="Upcoming reviews"
            description="Next 14 days. Today includes anything overdue."
          />
          <ReviewForecastChart forecast={progress.forecast} day={day} />
        </Card>
      </div>

      <div className="grid gap-4 md:gap-6 lg:grid-cols-2">
        <Card variant="static">
          <CardHeader
            as="h2"
            title="Learned and mastered"
            description="Algorithms you have now, by when you reached each stage. Last 12 weeks."
          />
          <LearningChart milestones={progress.milestones} day={day} />
        </Card>

        <Card variant="static">
          <CardHeader as="h2" title="By set" />
          {progress.sets.length === 0 ? (
            <EmptyState title="No library sets started" />
          ) : (
            <ul className="space-y-4">
              {progress.sets.map((set) => (
                <li key={set._id}>
                  <ProgressLabel
                    value={`${set.counts.started} / ${set.counts.total}, ${set.counts.mastered} mastered`}
                  >
                    <Link
                      href={`/cube-lab/algorithm-trainer/sets/${set.slug}`}
                      className="type-label hover:text-(--primary) transition-colors"
                    >
                      {set.name}
                    </Link>
                  </ProgressLabel>
                  <ProgressBar
                    value={set.counts.started}
                    max={Math.max(1, set.counts.total)}
                    label={`${set.name}: ${set.counts.started} of ${set.counts.total} learned`}
                  />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <AlgorithmHeatmap activity={progress.activity} today={day.key} />
    </div>
  );
}

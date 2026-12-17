"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { BookOpen, CalendarClock, Flame, SlidersHorizontal, Target } from "lucide-react";
import { api } from "@/convex/_generated/api";
import {
  Button,
  ButtonLink,
  Card,
  CardHeader,
  EmptyState,
  PageHeader,
  ProgressBar,
  ProgressLabel,
  StatTile,
} from "@/components/ui";
import { formatDue } from "@/lib/algorithms/format";
import { practiceHref } from "@/lib/algorithms/practice-url";
import { useTrainerDay } from "@/lib/hooks/useTrainerDay";
import AlgorithmTrainerTour from "./AlgorithmTrainerTour";
import LimitsDialog from "./LimitsDialog";
import PracticeModeCard from "./PracticeModeCard";
import RecommendationCard from "./RecommendationCard";
import { TodaySkeleton } from "./TrainerSkeletons";

const LIBRARY = "/cube-lab/algorithm-trainer/library";

/** What to do today, and why. */
export default function TodayView() {
  const day = useTrainerDay();
  const today = useQuery(api.trainerViews.getToday, { day });
  const [editingLimits, setEditingLimits] = useState(false);

  if (!today) return <TodaySkeleton />;
  const { due, learn, focus, streak } = today;
  const heldBack = due.total - due.now;

  return (
    <div className="space-y-4 md:space-y-6">
      <PageHeader
        title="Today"
        description={
          today.nextDueAt !== null && due.total === 0
            ? `Next review ${formatDue(today.nextDueAt, day)}.`
            : "Short sessions, spaced out. We keep track of what comes next."
        }
        className="mb-0"
      />

      <RecommendationCard recommendation={today.recommendation} />

      <section aria-labelledby="practice-heading" data-tour="practice-modes">
        <div className="flex items-center justify-between gap-3 mb-3">
          <h2 id="practice-heading" className="type-section-title">
            Practice
          </h2>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setEditingLimits(true)}
            iconLeft={<SlidersHorizontal aria-hidden className="w-4 h-4" />}
            data-tour="daily-limits"
          >
            Daily limits
          </Button>
        </div>
        <div className="grid gap-3 sm:gap-4 md:grid-cols-3">
          <PracticeModeCard
            icon={<CalendarClock aria-hidden />}
            title="Due for Review"
            count={due.now}
            detail={
              due.now > 0
                ? heldBack > 0
                  ? `${heldBack} more held back by your daily limit`
                  : "Scheduled for today"
                : heldBack > 0
                  ? `Daily limit reached. ${heldBack} can wait, or review them now.`
                  : "Nothing due"
            }
            href={
              due.total > 0
                ? practiceHref({ mode: "due", ignoreLimit: due.now === 0 })
                : undefined
            }
          />
          <PracticeModeCard
            icon={<BookOpen aria-hidden />}
            title="Learn New"
            count={learn.now}
            detail={
              learn.now > 0
                ? `Next from ${focus?.name}`
                : learn.pausedByBacklog
                  ? "Paused until your reviews are under control"
                  : !focus || focus.counts.started >= focus.counts.total
                    ? "Choose another set to continue"
                    : "Daily limit reached"
            }
            href={learn.now > 0 ? practiceHref({ mode: "learn" }) : undefined}
          />
          <PracticeModeCard
            icon={<Target aria-hidden />}
            title="Weak Algorithms"
            count={today.weak}
            detail={today.weak > 0 ? "Missed often or slow to spot" : "None right now"}
            href={today.weak > 0 ? practiceHref({ mode: "weak" }) : undefined}
          />
        </div>
      </section>

      <div className="grid gap-4 md:gap-6 lg:grid-cols-2">
        <Card variant="static" data-tour="focus">
          <CardHeader
            as="h2"
            title="Learning focus"
            description="Learn New draws from this set."
            actions={
              <ButtonLink href={LIBRARY} variant="secondary" size="sm">
                Change
              </ButtonLink>
            }
          />
          {focus ? (
            <>
              <Link
                href={focus.href}
                className="type-card-title hover:text-(--primary) transition-colors"
              >
                {focus.name}
              </Link>
              <div className="mt-3">
                <ProgressLabel value={`${focus.counts.started} / ${focus.counts.total}`}>
                  Learned, {focus.counts.mastered} mastered
                </ProgressLabel>
                <ProgressBar
                  value={focus.counts.started}
                  max={Math.max(1, focus.counts.total)}
                  label={`${focus.name}: ${focus.counts.started} of ${focus.counts.total} learned`}
                />
              </div>
              {focus.nextUp.length > 0 && (
                <p className="type-caption mt-3">
                  Next up:{" "}
                  {focus.nextUp.map((item, index) => (
                    <span key={item.key}>
                      {index > 0 && ", "}
                      <Link href={item.href} className="text-(--primary) hover:underline">
                        {item.name}
                      </Link>
                    </span>
                  ))}
                </p>
              )}
            </>
          ) : (
            <EmptyState
              icon={<BookOpen />}
              title="Nothing left to start"
              description="You've started every algorithm in the library."
            />
          )}
        </Card>

        <div className="grid grid-cols-2 gap-3 content-start">
          <StatTile
            mono={false}
            label="Learned"
            value={today.learned}
            hint={`${today.mastered} mastered`}
          />
          <StatTile
            mono={false}
            label="Streak"
            icon={<Flame aria-hidden />}
            value={`${streak.current} ${streak.current === 1 ? "day" : "days"}`}
            hint={
              streak.current > 0 && !streak.activeToday
                ? "Practise today to keep it"
                : `Best: ${streak.longest}`
            }
          />
          <StatTile mono={false} label="Reviewed today" value={today.done.reviews} />
          <StatTile
            mono={false}
            label="New today"
            value={`${today.done.newLearned} / ${today.limits.newPerDay}`}
          />
        </div>
      </div>

      <AlgorithmTrainerTour />
      {editingLimits && (
        <LimitsDialog open onClose={() => setEditingLimits(false)} limits={today.limits} />
      )}
    </div>
  );
}

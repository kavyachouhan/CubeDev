"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import { CheckCircle2, FolderOpen } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { ButtonLink, Card, EmptyState, PageHeader } from "@/components/ui";
import { localDay } from "@/lib/algorithms/day";
import { parsePracticeParams, practiceHref, type PracticeRequest } from "@/lib/algorithms/practice-url";
import type { PracticeMode } from "@/lib/algorithms/queue";
import PracticeSession from "./PracticeSession";
import type { PracticeQueue } from "./usePracticeSession";
import { PracticeSkeleton } from "../TrainerSkeletons";

const TODAY = "/cube-lab/algorithm-trainer";
const LIBRARY = "/cube-lab/algorithm-trainer/library";

const MODES: Record<PracticeMode, { title: string; description: string }> = {
  due: { title: "Due for Review", description: "Most likely to be forgotten first." },
  learn: { title: "Learn New", description: "See each algorithm, then recall it." },
  weak: { title: "Weak Algorithms", description: "The ones you keep missing or are slow to spot." },
  revision: { title: "Full Revision", description: "Everything you've started in this set." },
  custom: { title: "Custom Practice", description: "The algorithms you chose." },
};

function backTarget(request: PracticeRequest) {
  if (request.customSetId) {
    return { href: `${TODAY}/custom/${request.customSetId}`, label: "Back to set" };
  }
  if (request.setSlug) {
    return { href: `${TODAY}/sets/${request.setSlug}`, label: "Back to set" };
  }
  return { href: TODAY, label: "Today" };
}

export default function PracticeView() {
  const params = useSearchParams();
  // A new URL is a new session.
  return <Practice key={params.toString()} request={parsePracticeParams(params)} />;
}

function Practice({ request }: { request: PracticeRequest }) {
  const [day] = useState(() => localDay(new Date()));
  // The queue is fixed once loaded: it would otherwise shrink as answers are saved.
  const [queue, setQueue] = useState<PracticeQueue | null>(null);
  const loaded = useQuery(
    api.trainerViews.getPracticeQueue,
    queue ? "skip" : { ...request, day },
  );
  if (loaded && !queue) setQueue(loaded);

  const { title, description } = MODES[request.mode];
  if (!queue) return <PracticeSkeleton />;
  return (
    <>
      <PageHeader
        back={backTarget(request)}
        title={title}
        description={queue.scope ? `${queue.scope}. ${description}` : description}
      />
      {queue.items.length > 0 ? (
        <PracticeSession items={queue.items} mode={request.mode} />
      ) : (
        <Card variant="static">
          <NothingToPractise mode={request.mode} queue={queue} />
        </Card>
      )}
    </>
  );
}

function NothingToPractise({ mode, queue }: { mode: PracticeMode; queue: PracticeQueue }) {
  const today = (
    <ButtonLink href={TODAY} variant="secondary">
      Back to Today
    </ButtonLink>
  );
  const library = <ButtonLink href={LIBRARY}>Open library</ButtonLink>;

  switch (mode) {
    case "due":
      return queue.heldBack > 0 ? (
        <EmptyState
          size="page"
          icon={<CheckCircle2 />}
          title="That's your limit for today"
          description={`${queue.heldBack} more can wait until tomorrow, or you can keep going.`}
          action={
            <ButtonLink href={practiceHref({ mode: "due", ignoreLimit: true })}>
              Review {queue.heldBack} more
            </ButtonLink>
          }
          secondaryAction={today}
        />
      ) : (
        <EmptyState
          size="page"
          icon={<CheckCircle2 />}
          title="Nothing is due"
          description="Your reviews are up to date."
          action={today}
        />
      );
    case "learn":
      if (queue.learnBlockedBy === "backlog") {
        return (
          <EmptyState
            size="page"
            icon={<CheckCircle2 />}
            title="Catch up first"
            description="You have more reviews waiting than your daily limit, so new algorithms are paused."
            action={<ButtonLink href={practiceHref({ mode: "due" })}>Start review</ButtonLink>}
            secondaryAction={today}
          />
        );
      }
      return queue.learnBlockedBy === "limit" ? (
        <EmptyState
          size="page"
          icon={<CheckCircle2 />}
          title="Enough new ones for today"
          description="You've reached your daily limit for new algorithms. You can change it from Today."
          action={today}
        />
      ) : (
        <EmptyState
          size="page"
          icon={<CheckCircle2 />}
          title="You've started them all"
          description="Choose another set to learn from."
          action={library}
          secondaryAction={today}
        />
      );
    case "weak":
      return (
        <EmptyState
          size="page"
          icon={<CheckCircle2 />}
          title="No weak algorithms"
          description="Algorithms show up here when you keep missing them or are slow to recognise them."
          action={today}
        />
      );
    case "revision":
      return (
        <EmptyState
          size="page"
          icon={<FolderOpen />}
          title="Nothing to revise yet"
          description="Start learning some algorithms in this set first."
          action={library}
        />
      );
    case "custom":
      return (
        <EmptyState
          size="page"
          icon={<FolderOpen />}
          title="No algorithms selected"
          description="Pick some from a set page, or add algorithms to your custom set."
          action={library}
        />
      );
  }
}

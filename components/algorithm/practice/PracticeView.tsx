"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import { CheckCircle2, CloudOff, FolderOpen } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Alert, ButtonLink, CalloutCard, Card, EmptyState, PageHeader } from "@/components/ui";
import { useOfflineSync } from "@/components/offline/OfflineSyncProvider";
import {
  OFFLINE_FEATURES,
  OfflineChoices,
  useIsOffline,
} from "@/components/offline/OfflineGate";
import {
  applyPendingPractice,
  buildOfflineQueue,
  type OfflinePack,
} from "@/lib/algorithms/offline-queue";
import { isTrainerOp } from "@/lib/offline/outbox";
import { TRAINER_PACK_KEY } from "../TrainerPackKeeper";
import { localDay } from "@/lib/algorithms/day";
import { parsePracticeParams, practiceHref, type PracticeRequest } from "@/lib/algorithms/practice-url";
import type { PracticeMode } from "@/lib/algorithms/queue";
import PracticeSession from "./PracticeSession";
import type { PracticeQueue } from "./usePracticeSession";
import { PracticeSkeleton } from "../TrainerSkeletons";

/** How long to let earlier answers upload before practising without them. */
const UPLOAD_WAIT_MS = 6_000;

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
  const [fromDevice, setFromDevice] = useState<{
    unavailable: number;
    offline: boolean;
  } | null>(null);
  const [noPack, setNoPack] = useState(false);
  const offlineNow = useIsOffline();
  const sync = useOfflineSync();
  const syncRef = useRef(sync);
  syncRef.current = sync;

  // Answers given offline must reach the server before it builds a queue, or
  // it would ask for the same algorithms again and refuse the new answers.
  // If they can't get there soon, practise from this device's copy, which
  // already counts them.
  const unsent = sync.state.ops.some((op) => isTrainerOp(op) && !op.failed);
  const [waitedLongEnough, setWaitedLongEnough] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setWaitedLongEnough(true), UPLOAD_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const onThisDevice = offlineNow || (unsent && waitedLongEnough);
  const isUploading = !onThisDevice && (unsent || (!sync.ready && !waitedLongEnough));

  const loaded = useQuery(
    api.trainerViews.getPracticeQueue,
    queue || onThisDevice || isUploading ? "skip" : { ...request, day },
  );
  if (loaded && !queue) setQueue(loaded);

  // Offline: build the session from the pack stored on this device, with the
  // practice not yet synced applied, using the server's own rules.
  useEffect(() => {
    if (queue || !onThisDevice || !sync.ready) return;
    let cancelled = false;
    void syncRef.current.readCache<OfflinePack>(TRAINER_PACK_KEY).then((pack) => {
      if (cancelled) return;
      if (!pack) {
        setNoPack(true);
        return;
      }
      const view = applyPendingPractice(pack, syncRef.current.state.ops, day);
      const built = buildOfflineQueue(pack, view, request, day);
      setFromDevice({ unavailable: built.unavailable, offline: offlineNow });
      setQueue(built);
    });
    return () => {
      cancelled = true;
    };
  }, [queue, onThisDevice, sync.ready, day, request]);

  const { title, description } = MODES[request.mode];
  if (!queue && noPack) {
    return (
      <div className="space-y-4 sm:space-y-6">
        <CalloutCard
          tone="warning"
          icon={<CloudOff aria-hidden />}
          title="Practice isn't saved on this device yet"
          description="Open the Algorithm Trainer once while you're online. After that, you can practise here offline and your answers sync automatically."
        />
        <OfflineChoices choices={OFFLINE_FEATURES.slice(0, 2)} />
      </div>
    );
  }
  if (!queue) {
    return (
      <>
        {isUploading && unsent && (
          <p role="status" className="type-caption mb-3">
            Syncing the answers you gave offline…
          </p>
        )}
        <PracticeSkeleton />
      </>
    );
  }
  return (
    <>
      <PageHeader
        back={backTarget(request)}
        title={title}
        description={queue.scope ? `${queue.scope}. ${description}` : description}
      />
      {fromDevice && (
        <Alert
          tone="warning"
          title={fromDevice.offline ? "You're offline" : "Still syncing your last answers"}
          className="mb-4"
        >
          You&apos;re practising with the algorithms saved on this device. Your answers will
          sync {fromDevice.offline ? "when you're back online" : "with the earlier ones"}.
          {fromDevice.unavailable > 0 &&
            ` ${fromDevice.unavailable} of the algorithms you picked aren't saved here yet, so they're left out.`}
        </Alert>
      )}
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

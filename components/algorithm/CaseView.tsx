"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  FolderPlus,
  MoreVertical,
  Play,
  RotateCcw,
  Search,
  Timer,
  Undo2,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Menu,
  PageHeader,
  StatTile,
  useToast,
  type MenuItem,
} from "@/components/ui";
import { caseHref } from "@/lib/algorithms/catalog";
import { formatDue, formatOdds, formatSeconds } from "@/lib/algorithms/format";
import { practiceHref } from "@/lib/algorithms/practice-url";
import { MIN_RECALL_SAMPLES } from "@/lib/algorithms/recall-speed";
import { setupFor } from "@/lib/algorithms/setup";
import type { PuzzleID } from "@/lib/cubing/events";
import { useTrainerDay } from "@/lib/hooks/useTrainerDay";
import { logger } from "@/lib/logger";
import AddToSetDialog from "./AddToSetDialog";
import AlternativeAlgorithms from "./AlternativeAlgorithms";
import CubeVisualizer3D from "./CubeVisualizer3D";
import SpeedDrill from "./SpeedDrill";
import StageBadge from "./StageBadge";
import { useTrainerActions } from "./useTrainerActions";
import { CaseSkeleton } from "./TrainerSkeletons";

export default function CaseView({ slug }: { slug: string }) {
  const setSlug = useSearchParams().get("set") ?? undefined;
  const toast = useToast();
  const day = useTrainerDay();
  const detail = useQuery(api.trainerViews.getCase, { slug, setSlug, day });
  const changeAlgorithm = useMutation(api.trainer.changeAlgorithm);
  const actions = useTrainerActions();
  // Only matters before learning starts; after that the saved choice wins.
  const [pickedId, setPickedId] = useState<Id<"algorithms"> | null>(null);
  const [saving, setSaving] = useState(false);
  const [drilling, setDrilling] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [addingToSet, setAddingToSet] = useState(false);

  if (detail === undefined) return <CaseSkeleton />;
  if (detail === null) {
    return (
      <Card variant="static">
        <EmptyState
          size="page"
          icon={<Search />}
          title="Case not found"
          action={
            <ButtonLink href="/cube-lab/algorithm-trainer/library">Open library</ButtonLink>
          }
        />
      </Card>
    );
  }

  const { case: item, set, algorithms, progress, position } = detail;
  const ref = { kind: "case" as const, caseId: item._id };
  const current =
    algorithms.find((a) => a._id === (progress?.preferredAlgId ?? pickedId)) ?? algorithms[0];
  const notation = current?.notation ?? item.setupMoves;
  const setup = setupFor(notation);
  const puzzle = set.puzzle as PuzzleID;
  const practiceLink = practiceHref({ mode: "custom", caseIds: [item._id] });

  const run = async (action: () => Promise<unknown>) => {
    setSaving(true);
    await action();
    setSaving(false);
  };

  const chooseAlgorithm = async (algorithmId: Id<"algorithms">) => {
    if (!progress) {
      setPickedId(algorithmId);
      return;
    }
    try {
      const { reviewToday } = await changeAlgorithm({ caseId: item._id, algorithmId });
      toast.success("Algorithm changed", {
        description: reviewToday ? "It's due today, so you can practise the new one." : undefined,
      });
    } catch (error) {
      logger.error("algorithm_trainer.change_algorithm_failed", { error: String(error) });
      toast.error("Couldn't change the algorithm. Please try again.");
    }
  };

  const menuItems: MenuItem[] = progress
    ? [
        ...(progress.canUndoKnown
          ? [
              {
                label: "Undo already known",
                description: "Put it back to how it was before",
                icon: <Undo2 />,
                onSelect: () => void run(() => actions.undoKnown([ref])),
              },
            ]
          : []),
        ...(progress.stage === "learning"
          ? [
              {
                label: "I already know this",
                icon: <Check />,
                onSelect: () => void run(() => actions.markKnown([ref])),
              },
            ]
          : []),
        {
          label: "Reset progress",
          icon: <RotateCcw />,
          tone: "danger" as const,
          onSelect: () => setConfirmingReset(true),
        },
      ]
    : [];

  return (
    <div className="max-w-5xl mx-auto space-y-4 md:space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: "Library", href: "/cube-lab/algorithm-trainer/library" },
          { label: set.name, href: `/cube-lab/algorithm-trainer/sets/${set.slug}` },
          { label: item.name },
        ]}
        title={item.name}
        description={
          item.probability !== null
            ? `${set.name}, ${item.group}. Comes up ${formatOdds(item.probability)} solves`
            : `${set.name}, ${item.group}`
        }
        className="mb-0"
        eyebrow={
          <span className="flex gap-1.5">
            <StageBadge stage={progress?.stage ?? "new"} />
            {item.isStarter && <Badge tone="accent">Starter</Badge>}
          </span>
        }
        actions={
          progress ? (
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <Button
                variant="secondary"
                className="flex-1 sm:flex-none"
                onClick={() => setDrilling(true)}
                disabled={drilling}
                iconLeft={<Timer aria-hidden className="w-4 h-4" />}
              >
                Speed drill
              </Button>
              <ButtonLink
                href={practiceLink}
                className="flex-1 sm:flex-none"
                iconLeft={<Play aria-hidden className="w-4 h-4" />}
              >
                {progress.due ? "Review now" : "Practise"}
              </ButtonLink>
              <Menu
                title={`${item.name} actions`}
                items={menuItems}
                trigger={(props) => (
                  <IconButton {...props} aria-label="More actions" icon={<MoreVertical />} />
                )}
              />
            </div>
          ) : (
            <div className="flex items-center gap-2 w-full sm:w-auto *:flex-1 sm:*:flex-none">
              <Button
                variant="secondary"
                disabled={saving}
                onClick={() => void run(() => actions.markKnown([ref]))}
                iconLeft={<Check aria-hidden className="w-4 h-4" />}
              >
                Already know
              </Button>
              <Button
                loading={saving}
                onClick={() => void run(() => actions.startLearning(ref, current?._id))}
                iconLeft={<BookOpen aria-hidden className="w-4 h-4" />}
              >
                Start learning
              </Button>
            </div>
          )
        }
      />

      {progress && (
        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3">
          <StatTile
            mobileLayout="row"
            mono={false}
            label="Next review"
            tone={progress.due ? "warning" : "default"}
            value={<span className="capitalize">{formatDue(progress.dueAt, day)}</span>}
          />
          <StatTile
            mobileLayout="row"
            mono={false}
            label="Chance you remember"
            value={
              progress.stage === "learning" ? "Still learning" : `${Math.round(progress.recall * 100)}%`
            }
          />
          <StatTile
            mobileLayout="row"
            mono={false}
            label="Remembered"
            value={progress.reviewCount > 0 ? `${Math.round(progress.accuracyRate)}%` : "–"}
            hint={`${progress.reviewCount} answers, forgotten ${progress.lapseCount}×`}
          />
          <StatTile
            mobileLayout="row"
            label="Recognition"
            tone={progress.recognition.slow ? "warning" : "default"}
            value={
              progress.recognition.medianMs !== null
                ? formatSeconds(progress.recognition.medianMs)
                : "–"
            }
            hint={
              progress.recognition.medianMs !== null
                ? "Typical time to recall it"
                : `After ${MIN_RECALL_SAMPLES} timed recalls (${progress.recognition.samples} so far)`
            }
          />
          <StatTile
            mobileLayout="row"
            label="Execution"
            value={
              progress.executionTimes.length > 0
                ? formatSeconds(
                    progress.executionTimes.reduce((a, b) => a + b, 0) /
                      progress.executionTimes.length,
                  )
                : "–"
            }
            hint="Average of recent speed drills"
          />
        </div>
      )}

      {progress?.weakReason && (
        <Alert
          tone="warning"
          title={progress.weakReason}
          action={
            <ButtonLink href={practiceLink} size="sm" variant="secondary">
              Practise now
            </ButtonLink>
          }
        >
          {progress.weakKind === "speed"
            ? "You remember it but take a while to spot it. Check the recognition hints below, then practise until it's instant."
            : progress.stuck && algorithms.length > 1
              ? "This algorithm may not suit you. One of the alternatives below could stick better."
              : "A few clean recalls will get it back on track."}
        </Alert>
      )}

      {drilling && (
        <SpeedDrill
          algorithmRef={ref}
          notation={notation}
          previousTimes={progress?.executionTimes ?? []}
          onClose={() => setDrilling(false)}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-6 lg:items-start">
        <Card variant="static">
          <CubeVisualizer3D
            algorithm={notation}
            puzzle={puzzle}
            showNotation={false}
            height="280px"
          />
        </Card>

        <div className="space-y-4 md:space-y-6 min-w-0">
          <Card variant="static">
            <CardHeader
              as="h2"
              title={progress ? "Your algorithm" : "Algorithm"}
              actions={current?.isDefault && <Badge tone="primary">Recommended</Badge>}
              className="mb-2"
            />
            <p className="type-time text-base sm:text-lg wrap-break-word">{notation}</p>
            {current?.fingerTricks && <p className="type-body mt-2">{current.fingerTricks}</p>}
            {current?.notes && <p className="type-body mt-2">{current.notes}</p>}
            <div className="flex items-center justify-between gap-3 mt-4">
              <span className="type-caption">{current && `${current.moveCount} moves`}</span>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setAddingToSet(true)}
                iconLeft={<FolderPlus aria-hidden className="w-4 h-4" />}
              >
                Add to set
              </Button>
            </div>
          </Card>

          {(item.hints.length > 0 || setup) && (
            <Card variant="static" className="space-y-4">
              {item.hints.length > 0 && (
                <div>
                  <h3 className="type-label">How to recognise it</h3>
                  <ul className="type-body mt-1 list-disc pl-5 space-y-0.5">
                    {item.hints.map((hint) => (
                      <li key={hint}>{hint}</li>
                    ))}
                  </ul>
                </div>
              )}
              {setup && (
                <div>
                  <h3 className="type-label">Set it up from solved</h3>
                  <p className="type-time text-sm mt-1 wrap-break-word">{setup}</p>
                </div>
              )}
            </Card>
          )}

          {algorithms.length > 1 && current && (
            <Card variant="static">
              <AlternativeAlgorithms
                algorithms={algorithms}
                currentAlgId={current._id}
                onSelectAlgorithm={(id) => void chooseAlgorithm(id)}
                puzzleType={puzzle}
              />
            </Card>
          )}
        </div>
      </div>

      {position.total > 1 && (
        <nav
          aria-label="Cases in this set"
          className="grid grid-cols-[1fr_auto_1fr] items-center gap-2"
        >
          {position.previous ? (
            <ButtonLink
              size="sm"
              variant="secondary"
              href={caseHref(position.previous.slug, set.slug)}
              className="justify-self-start min-w-0 max-w-full"
              iconLeft={<ChevronLeft aria-hidden className="w-4 h-4 shrink-0" />}
            >
              <span className="truncate">{position.previous.name}</span>
            </ButtonLink>
          ) : (
            <span />
          )}
          <span className="type-caption">
            {position.index + 1} / {position.total}
          </span>
          {position.next && (
            <ButtonLink
              size="sm"
              variant="secondary"
              href={caseHref(position.next.slug, set.slug)}
              className="justify-self-end min-w-0 max-w-full"
              iconRight={<ChevronRight aria-hidden className="w-4 h-4 shrink-0" />}
            >
              <span className="truncate">{position.next.name}</span>
            </ButtonLink>
          )}
        </nav>
      )}

      {addingToSet && (
        <AddToSetDialog caseIds={[item._id]} onClose={() => setAddingToSet(false)} />
      )}
      <ConfirmDialog
        isOpen={confirmingReset}
        onClose={() => setConfirmingReset(false)}
        onConfirm={async () => {
          await actions.resetProgress(ref);
          setDrilling(false);
          setConfirmingReset(false);
        }}
        title="Reset progress?"
        description="This algorithm goes back to New, as if you'd never started it."
        itemName={item.name}
        warning="Its schedule and times are deleted. Your streak and activity don't change."
        confirmLabel="Reset"
        confirmingLabel="Resetting…"
      />
    </div>
  );
}

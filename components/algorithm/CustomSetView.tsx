"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import {
  BookOpen,
  Check,
  Code2,
  Copy,
  FolderOpen,
  MoreVertical,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Share2,
  Trash2,
  Undo2,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  ConfirmDeleteModal,
  EmptyState,
  IconButton,
  Menu,
  PageHeader,
  SearchInput,
  ShareMenu,
  useToast,
} from "@/components/ui";
import { useConfirmDelete } from "@/components/ui/useConfirmDelete";
import { formatDue } from "@/lib/algorithms/format";
import { practiceHref } from "@/lib/algorithms/practice-url";
import { useTrainerDay } from "@/lib/hooks/useTrainerDay";
import { logger } from "@/lib/logger";
import AddCasesModal from "./AddCasesModal";
import AddCustomAlgorithmModal from "./AddCustomAlgorithmModal";
import EditSetModal from "./EditSetModal";
import ExportSetMenu from "./ExportSetMenu";
import SetSummaryCard from "./SetSummaryCard";
import StageBadge from "./StageBadge";
import { useTrainerActions } from "./useTrainerActions";
import { CustomSetSkeleton } from "./TrainerSkeletons";

type CustomSetDetail = NonNullable<FunctionReturnType<typeof api.trainerViews.getCustomSet>>;
type CustomSetItem = CustomSetDetail["items"][number];

const LIBRARY = "/cube-lab/algorithm-trainer/library";

/** A user's own set. Visitors to a public set can read it and save a copy. */
export default function CustomSetView({ setId }: { setId: string }) {
  const router = useRouter();
  const toast = useToast();
  const day = useTrainerDay();
  // A private set looks missing until the session is ready.
  const { isLoading: authLoading } = useConvexAuth();
  const set = useQuery(api.trainerViews.getCustomSet, authLoading ? "skip" : { setId, day });
  const actions = useTrainerActions();
  const copySet = useMutation(api.algorithms.copyCustomSet);
  const addAlgorithm = useMutation(api.algorithms.addCustomAlgorithmToSet);
  const updateAlgorithm = useMutation(api.algorithms.updateCustomAlgorithmInSet);
  const removeAlgorithm = useMutation(api.algorithms.removeCustomAlgorithmFromSet);
  const removeCase = useMutation(api.algorithms.removeCaseFromCustomSet);

  const [search, setSearch] = useState("");
  const [copying, setCopying] = useState(false);
  const [dialog, setDialog] = useState<"details" | "cases" | "write" | null>(null);
  const [editing, setEditing] = useState<CustomSetItem | null>(null);

  const attempt = async (event: string, message: string, action: () => Promise<unknown>) => {
    try {
      await action();
      return true;
    } catch (error) {
      logger.error(`custom_set.${event}_failed`, { error: String(error) });
      toast.error(message);
      return false;
    }
  };

  const removal = useConfirmDelete<CustomSetItem>(async (item) => {
    if (!set) return;
    await attempt("remove", "Couldn't remove that. Please try again.", () =>
      item.ref.kind === "case"
        ? removeCase({ setId: set._id, caseId: item.ref.caseId })
        : removeAlgorithm({ setId: set._id, algorithmId: item.ref.algorithmId }),
    );
  });

  if (set === undefined) return <CustomSetSkeleton />;
  if (set === null) {
    return (
      <Card variant="static">
        <EmptyState
          size="page"
          icon={<FolderOpen />}
          title="Set not found"
          description="It may have been deleted or made private."
          action={<ButtonLink href={LIBRARY}>Open library</ButtonLink>}
        />
      </Card>
    );
  }

  const { counts, isOwner } = set;
  const query = search.trim().toLowerCase();
  const items = set.items.filter((item) =>
    `${item.name} ${item.setName} ${item.notation}`.toLowerCase().includes(query),
  );

  const saveCopy = async () => {
    setCopying(true);
    await attempt("copy", "Couldn't save a copy. Please try again.", async () => {
      const copyId = await copySet({ setId: set._id });
      toast.success("Saved to your sets");
      router.push(`/cube-lab/algorithm-trainer/custom/${copyId}`);
    });
    setCopying(false);
  };

  const addMenu = (
    <Menu
      title="Add algorithms"
      items={[
        {
          label: "From the library",
          description: "PLL, OLL, F2L and other sets",
          icon: <BookOpen />,
          onSelect: () => setDialog("cases"),
        },
        {
          label: "Write your own",
          description: "Your own name and notation",
          icon: <Code2 />,
          onSelect: () => setDialog("write"),
        },
      ]}
      trigger={(props) => (
        <Button
          {...props}
          variant="secondary"
          iconLeft={<Plus aria-hidden className="w-4 h-4" />}
        >
          Add algorithms
        </Button>
      )}
    />
  );

  const itemMenu = (item: CustomSetItem) => {
    const { progress, ref } = item;
    return [
      ...(progress === null
        ? [
            {
              label: "Start learning",
              icon: <BookOpen />,
              onSelect: () => void actions.startLearning(ref),
            },
            {
              label: "I already know this",
              icon: <Check />,
              onSelect: () => void actions.markKnown([ref]),
            },
          ]
        : []),
      ...(progress?.canUndoKnown
        ? [
            {
              label: "Undo already known",
              icon: <Undo2 />,
              onSelect: () => void actions.undoKnown([ref]),
            },
          ]
        : []),
      ...(ref.kind === "custom"
        ? [{ label: "Edit", icon: <Pencil />, onSelect: () => setEditing(item) }]
        : []),
      {
        label: "Remove from set",
        icon: <Trash2 />,
        tone: "danger" as const,
        onSelect: () => removal.request(item),
      },
    ];
  };

  return (
    <div className="space-y-4 md:space-y-6">
      <PageHeader
        breadcrumbs={[{ label: "Library", href: LIBRARY }, { label: set.name }]}
        title={set.name}
        description={set.description ?? undefined}
        className="mb-0"
        actions={
          isOwner ? (
            // Practise comes first on a phone, on a row of its own.
            <div className="flex flex-wrap gap-2 w-full sm:w-auto *:flex-1 sm:*:flex-none">
              <Button
                variant="secondary"
                onClick={() => setDialog("details")}
                iconLeft={<Pencil aria-hidden className="w-4 h-4" />}
              >
                Edit
              </Button>
              {set.isPublic && (
                <ShareMenu
                  title="Share set"
                  data={() => ({
                    title: `${set.name} on CubeDev`,
                    text: `${set.name}: ${counts.total} cubing algorithm${counts.total === 1 ? "" : "s"} on CubeDev`,
                    url: `${window.location.origin}/cube-lab/algorithm-trainer/custom/${set._id}`,
                  })}
                  trigger={(props) => (
                    <Button
                      {...props}
                      variant="secondary"
                      iconLeft={<Share2 aria-hidden className="w-4 h-4" />}
                    >
                      Share
                    </Button>
                  )}
                />
              )}
              {counts.total > 0 && <ExportSetMenu source={{ customSetId: set._id }} />}
              {counts.total > 0 && (
                <ButtonLink
                  href={practiceHref({ mode: "custom", customSetId: set._id })}
                  className="order-first basis-full! sm:order-none sm:basis-auto!"
                  iconLeft={<Play aria-hidden className="w-4 h-4" />}
                >
                  Practise all {counts.total}
                </ButtonLink>
              )}
            </div>
          ) : (
            <Button
              onClick={() => void saveCopy()}
              loading={copying}
              loadingText="Saving…"
              iconLeft={<Copy aria-hidden className="w-4 h-4" />}
            >
              Save a copy
            </Button>
          )
        }
      />

      {isOwner && counts.total > 0 && (
        <SetSummaryCard
          counts={counts}
          focusLabel={set.isFocus ? "Focus" : undefined}
          actions={
            (counts.started > 0 || (!set.isFocus && counts.started < counts.total)) && (
              <>
                {counts.started > 0 && (
                  <ButtonLink
                    variant="secondary"
                    href={practiceHref({ mode: "revision", customSetId: set._id })}
                    iconLeft={<RotateCcw aria-hidden className="w-4 h-4" />}
                  >
                    Revise {counts.started}
                  </ButtonLink>
                )}
                {!set.isFocus && counts.started < counts.total && (
                  <Button
                    variant="secondary"
                    onClick={() =>
                      void actions.setFocus({ kind: "custom", customSetId: set._id }, set.name)
                    }
                    iconLeft={<BookOpen aria-hidden className="w-4 h-4" />}
                  >
                    Learn this set
                  </Button>
                )}
              </>
            )
          }
        />
      )}

      {counts.total > 0 && (
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1 min-w-0">
            <SearchInput
              value={search}
              onChange={setSearch}
              aria-label="Search algorithms"
              placeholder="Search names or notation…"
            />
          </div>
          {isOwner && addMenu}
        </div>
      )}

      {counts.total === 0 ? (
        <Card variant="static">
          <EmptyState
            size="page"
            icon={<Code2 />}
            title="No algorithms yet"
            description={
              isOwner ? "Add cases from the library, or write your own." : "This set is empty."
            }
            action={isOwner ? addMenu : undefined}
          />
        </Card>
      ) : items.length === 0 ? (
        <Card variant="static">
          <EmptyState icon={<Search />} title={`Nothing matches "${search}"`} />
        </Card>
      ) : (
        <ul className="grid gap-2">
          {items.map((item) => (
            <Card as="li" key={item.key} variant="static" padding="md">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.ref.kind === "case" ? (
                      <Link
                        href={item.href}
                        className="type-label hover:text-(--primary) transition-colors"
                      >
                        {item.name}
                      </Link>
                    ) : (
                      <span className="type-label">{item.name}</span>
                    )}
                    <Badge>{item.ref.kind === "case" ? item.setName : "Your own"}</Badge>
                    {isOwner && <StageBadge stage={item.progress?.stage ?? "new"} />}
                    {item.progress && (
                      <span className="type-caption">
                        {item.progress.weakReason ??
                          `Review ${formatDue(item.progress.dueAt, day)}`}
                      </span>
                    )}
                  </div>
                  <p className="type-time text-sm text-(--text-secondary) mt-1.5 wrap-break-word">
                    {item.notation}
                  </p>
                  {item.ref.kind === "custom" && item.notes && (
                    <p className="type-caption mt-1 wrap-break-word">{item.notes}</p>
                  )}
                </div>
                {isOwner && (
                  <Menu
                    title={`${item.name} actions`}
                    items={itemMenu(item)}
                    trigger={(props) => (
                      <IconButton
                        {...props}
                        size="sm"
                        aria-label={`Actions for ${item.name}`}
                        icon={<MoreVertical />}
                      />
                    )}
                  />
                )}
              </div>
            </Card>
          ))}
        </ul>
      )}

      {dialog === "details" && <EditSetModal set={set} onClose={() => setDialog(null)} />}
      {dialog === "cases" && (
        <AddCasesModal
          setId={set._id}
          existingCaseIds={set.caseIds}
          onClose={() => setDialog(null)}
        />
      )}
      {(dialog === "write" || editing?.ref.kind === "custom") && (
        <AddCustomAlgorithmModal
          isOpen
          initialData={
            editing
              ? { name: editing.name, notation: editing.notation, notes: editing.notes ?? "" }
              : undefined
          }
          onClose={() => {
            setDialog(null);
            setEditing(null);
          }}
          onSubmit={async (data) => {
            const saved = await attempt(
              "save_algorithm",
              "Couldn't save the algorithm. Please try again.",
              () =>
                editing?.ref.kind === "custom"
                  ? updateAlgorithm({
                      setId: set._id,
                      algorithmId: editing.ref.algorithmId,
                      ...data,
                    })
                  : addAlgorithm({ setId: set._id, ...data }),
            );
            if (saved) {
              setDialog(null);
              setEditing(null);
            }
            return saved;
          }}
        />
      )}
      <ConfirmDeleteModal
        isOpen={removal.isOpen}
        onClose={removal.cancel}
        onConfirm={removal.confirm}
        isDeleting={removal.isDeleting}
        title="Remove from set?"
        description="Are you sure you want to remove this algorithm?"
        itemName={removal.target?.name}
        warning={
          removal.target?.ref.kind === "custom"
            ? "You wrote this one, so it's deleted along with its progress."
            : "Your progress on it is kept."
        }
        confirmLabel="Remove"
      />
    </div>
  );
}

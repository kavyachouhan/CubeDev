"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { FolderPlus, Globe, MoreVertical, Plus, Search, Trash2, Upload } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Focus } from "@/convex/trainerModel";
import {
  Badge,
  Button,
  Card,
  ConfirmDeleteModal,
  EmptyState,
  IconButton,
  Menu,
  PageHeader,
  SearchInput,
  SelectMenu,
  useToast,
} from "@/components/ui";
import { useConfirmDelete } from "@/components/ui/useConfirmDelete";
import { useTrainerDay } from "@/lib/hooks/useTrainerDay";
import { logger } from "@/lib/logger";
import CreateSetModal from "./CreateSetModal";
import ImportSetModal from "./ImportSetModal";
import SetProgressCard from "./SetProgressCard";
import { useTrainerActions } from "./useTrainerActions";
import { LibrarySkeleton } from "./TrainerSkeletons";

type Library = NonNullable<FunctionReturnType<typeof api.trainerViews.getLibrary>>;
type CustomSet = Library["customSets"][number];

const BASE = "/cube-lab/algorithm-trainer";

const LEVELS = [
  {
    id: "beginner",
    title: "Beginner",
    description: "Small, useful subsets to start with. They count towards the full sets too.",
  },
  { id: "intermediate", title: "Intermediate", description: "Full sets most speedcubers learn." },
  { id: "advanced", title: "Advanced", description: "Large or specialised sets." },
] as const;

/** "3x3x3" → "3×3". */
const puzzleLabel = (puzzle: string) =>
  /^(\d)x\1x\1$/.test(puzzle) ? puzzle.slice(0, 3).replace("x", "×") : puzzle;

/** Every set by level, with the user's own alongside. */
export default function LibraryView() {
  const router = useRouter();
  const toast = useToast();
  const library = useQuery(api.trainerViews.getLibrary, { day: useTrainerDay() });
  const deleteSet = useMutation(api.algorithms.deleteCustomSet);
  const { setFocus } = useTrainerActions();
  const [puzzle, setPuzzle] = useState("all");
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<"create" | "import" | null>(null);

  const removal = useConfirmDelete<CustomSet>(async (set) => {
    try {
      await deleteSet({ setId: set._id });
      toast.success("Set deleted");
    } catch (error) {
      logger.error("custom_set.delete_failed", { error: String(error) });
      toast.error("Couldn't delete the set. Please try again.");
    }
  });

  if (!library) return <LibrarySkeleton />;

  const query = search.trim().toLowerCase();
  const matches = (name: string, description?: string) =>
    `${name} ${description ?? ""}`.toLowerCase().includes(query);
  const puzzles = [...new Set(library.sets.map((s) => s.puzzle))];
  const focus = library.focus;

  const focusButton = (target: Focus, name: string, isFocus: boolean, finished: boolean) =>
    isFocus || finished ? null : (
      <Button size="sm" variant="secondary" onClick={() => void setFocus(target, name)}>
        Learn this
      </Button>
    );

  const visibleSets = library.sets.filter((s) => puzzle === "all" || s.puzzle === puzzle);
  const cardsFor = (level: (typeof LEVELS)[number]["id"]) => [
    ...(level === "beginner"
      ? visibleSets.flatMap((set) => {
          const name = `${set.name} starter cases`;
          if (!set.starter || !matches(name)) return [];
          const isFocus =
            focus?.kind === "set" && focus.setId === set._id && focus.starterOnly;
          return [
            <SetProgressCard
              key={`${set._id}-starter`}
              name={name}
              description={`The ${set.starter.total} cases worth knowing before the full set.`}
              href={`${BASE}/sets/${set.slug}?level=starter`}
              counts={set.starter}
              isFocus={isFocus}
              actions={focusButton(
                { kind: "set", setId: set._id, starterOnly: true },
                name,
                isFocus,
                set.starter.started >= set.starter.total,
              )}
            />,
          ];
        })
      : []),
    ...visibleSets
      .filter((set) => set.difficulty === level && matches(set.name, set.description))
      .map((set) => {
        const isFocus = focus?.kind === "set" && focus.setId === set._id && !focus.starterOnly;
        return (
          <SetProgressCard
            key={set._id}
            name={set.name}
            description={set.description}
            href={`${BASE}/sets/${set.slug}`}
            counts={set.counts}
            isFocus={isFocus}
            badges={set.puzzle !== "3x3x3" && <Badge>{puzzleLabel(set.puzzle)}</Badge>}
            actions={focusButton(
              { kind: "set", setId: set._id, starterOnly: false },
              set.name,
              isFocus,
              set.counts.started >= set.counts.total,
            )}
          />
        );
      }),
  ];

  const levels = LEVELS.map((level) => ({ ...level, cards: cardsFor(level.id) })).filter(
    (level) => level.cards.length > 0,
  );
  const customSets = library.customSets.filter((s) => matches(s.name, s.description));

  return (
    <div className="space-y-6 md:space-y-8">
      <PageHeader
        title="Library"
        description="Choose what to learn. Progress is shared, whichever set an algorithm is in."
        className="mb-0"
      />

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex-1 min-w-0">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search sets…"
            aria-label="Search sets"
          />
        </div>
        {puzzles.length > 1 && (
          <SelectMenu
            label="Puzzle"
            value={puzzle}
            onChange={setPuzzle}
            fullWidth={false}
            className="w-full sm:w-44"
            searchable={puzzles.length > 8}
            options={[
              { value: "all", label: "All puzzles" },
              ...puzzles.map((p) => ({ value: p, label: puzzleLabel(p) })),
            ]}
          />
        )}
      </div>

      {puzzle === "all" && (
        <section aria-labelledby="my-sets-heading">
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-3">
            <div>
              <h2 id="my-sets-heading" className="type-section-title">
                My sets
              </h2>
              <p className="type-caption mt-0.5">
                Group algorithms your way, or add your own.
              </p>
            </div>
            <div className="flex gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setDialog("import")}
                iconLeft={<Upload aria-hidden className="w-4 h-4" />}
              >
                Import
              </Button>
              <Button
                size="sm"
                onClick={() => setDialog("create")}
                iconLeft={<Plus aria-hidden className="w-4 h-4" />}
              >
                New set
              </Button>
            </div>
          </div>
          {library.customSets.length === 0 ? (
            <Card variant="static">
              <EmptyState
                icon={<FolderPlus />}
                title="No sets of your own yet"
                description="Create one, or pick cases on any set page and add them."
              />
            </Card>
          ) : customSets.length === 0 ? (
            <p className="type-body">None of your sets match &ldquo;{search}&rdquo;.</p>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {customSets.map((set) => {
                const isFocus = focus?.kind === "custom" && focus.customSetId === set._id;
                return (
                  <SetProgressCard
                    key={set._id}
                    name={set.name}
                    description={set.description}
                    href={`${BASE}/custom/${set._id}`}
                    counts={set.counts}
                    isFocus={isFocus}
                    badges={set.isPublic && <Badge icon={<Globe />}>Public</Badge>}
                    actions={
                      <>
                        {focusButton(
                          { kind: "custom", customSetId: set._id },
                          set.name,
                          isFocus,
                          set.counts.started >= set.counts.total,
                        )}
                        <Menu
                          title={`${set.name} actions`}
                          items={[
                            {
                              label: "Delete set",
                              icon: <Trash2 />,
                              tone: "danger",
                              onSelect: () => removal.request(set),
                            },
                          ]}
                          trigger={(props) => (
                            <IconButton
                              {...props}
                              size="sm"
                              className="ml-auto"
                              aria-label={`Actions for ${set.name}`}
                              icon={<MoreVertical />}
                            />
                          )}
                        />
                      </>
                    }
                  />
                );
              })}
            </div>
          )}
        </section>
      )}

      {levels.map((level) => (
        <section key={level.id} aria-labelledby={`${level.id}-heading`}>
          <h2 id={`${level.id}-heading`} className="type-section-title">
            {level.title}
          </h2>
          <p className="type-caption mt-0.5 mb-3">{level.description}</p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">{level.cards}</div>
        </section>
      ))}
      {levels.length === 0 && (
        <Card variant="static">
          <EmptyState
            icon={<Search />}
            title={query ? `No sets match "${search}"` : "No sets available yet"}
          />
        </Card>
      )}

      {dialog === "create" && (
        <CreateSetModal
          onClose={() => setDialog(null)}
          onCreated={(setId) => router.push(`${BASE}/custom/${setId}`)}
        />
      )}
      {dialog === "import" && (
        <ImportSetModal
          onClose={() => setDialog(null)}
          onImported={(setId) => router.push(`${BASE}/custom/${setId}`)}
        />
      )}
      <ConfirmDeleteModal
        isOpen={removal.isOpen}
        onClose={removal.cancel}
        onConfirm={removal.confirm}
        isDeleting={removal.isDeleting}
        title="Delete set?"
        description="Are you sure you want to delete this set?"
        itemName={removal.target?.name}
        warning="Algorithms you wrote in this set are deleted with their progress. Progress on library algorithms is kept."
        confirmLabel="Delete set"
      />
    </div>
  );
}

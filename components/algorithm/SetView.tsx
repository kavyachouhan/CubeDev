"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { BookOpen, Check, CheckCheck, FolderPlus, RotateCcw, Search, Undo2 } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  Checkbox,
  EmptyState,
  PageHeader,
  SearchInput,
  SelectMenu,
  cardClasses,
} from "@/components/ui";
import { caseHref } from "@/lib/algorithms/catalog";
import type { TrainerDay } from "@/lib/algorithms/day";
import { formatDue } from "@/lib/algorithms/format";
import { practiceHref } from "@/lib/algorithms/practice-url";
import { useTrainerDay } from "@/lib/hooks/useTrainerDay";
import AddToSetDialog from "./AddToSetDialog";
import ExportSetMenu from "./ExportSetMenu";
import SelectionBar, { type SelectionAction } from "./SelectionBar";
import SetSummaryCard from "./SetSummaryCard";
import StageBadge from "./StageBadge";
import { useTrainerActions } from "./useTrainerActions";
import { SetSkeleton } from "./TrainerSkeletons";

type SetDetail = NonNullable<FunctionReturnType<typeof api.trainerViews.getSet>>;
type SetCase = SetDetail["cases"][number];
type Filter = "all" | "starter" | "new" | "learning" | "reviewing" | "mastered" | "due" | "weak";

/** Practice links carry the selection, so it has to fit in a URL. */
const MAX_PRACTICE_SELECTION = 50;

const FILTERS: Array<{ value: Filter; label: string }> = [
  { value: "all", label: "All cases" },
  { value: "starter", label: "Starter cases" },
  { value: "new", label: "Not started" },
  { value: "learning", label: "Learning" },
  { value: "reviewing", label: "Reviewing" },
  { value: "mastered", label: "Mastered" },
  { value: "due", label: "Due today" },
  { value: "weak", label: "Weak" },
];

function matchesFilter(item: SetCase, filter: Filter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "starter":
      return item.isStarter;
    case "new":
      return item.progress === null;
    case "due":
      return item.progress?.due ?? false;
    case "weak":
      return Boolean(item.progress?.weakReason);
    default:
      return item.progress?.stage === filter;
  }
}

export default function SetView({ slug }: { slug: string }) {
  const params = useSearchParams();
  const day = useTrainerDay();
  const detail = useQuery(api.trainerViews.getSet, { slug, day });
  const { markKnown, undoKnown, setFocus } = useTrainerActions();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>(
    params.get("level") === "starter" ? "starter" : "all",
  );
  const [selected, setSelected] = useState<ReadonlySet<Id<"algorithmCases">>>(new Set());
  const [addingToSet, setAddingToSet] = useState(false);
  const [saving, setSaving] = useState(false);

  const groups = useMemo(() => {
    const visible = (detail?.cases ?? []).filter(
      (c) =>
        matchesFilter(c, filter) && c.name.toLowerCase().includes(search.trim().toLowerCase()),
    );
    const byGroup = new Map<string, SetCase[]>();
    for (const item of visible) {
      byGroup.set(item.group, [...(byGroup.get(item.group) ?? []), item]);
    }
    return [...byGroup];
  }, [detail?.cases, filter, search]);

  if (detail === undefined) return <SetSkeleton />;
  if (detail === null) {
    return (
      <Card variant="static">
        <EmptyState
          size="page"
          icon={<Search />}
          title="Set not found"
          action={
            <ButtonLink href="/cube-lab/algorithm-trainer/library">Open library</ButtonLink>
          }
        />
      </Card>
    );
  }

  const { set, counts, focus, signedIn } = detail;
  const finished = counts.started >= counts.total;
  const visibleIds = groups.flatMap(([, items]) => items.map((c) => c._id));
  const selectedCases = detail.cases.filter((c) => selected.has(c._id));
  const canMark = selectedCases.filter(
    (c) => c.progress === null || c.progress.stage === "learning",
  );
  const canUndo = selectedCases.filter((c) => c.progress?.canUndoKnown);
  const toRefs = (items: SetCase[]) =>
    items.map((c) => ({ kind: "case" as const, caseId: c._id }));

  const clear = () => setSelected(new Set());
  const toggle = (ids: Id<"algorithmCases">[], on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const run = async (action: () => Promise<boolean>) => {
    setSaving(true);
    if (await action()) clear();
    setSaving(false);
  };

  const allShown = visibleIds.every((id) => selected.has(id));
  const selectionActions: SelectionAction[] = [
    {
      label: allShown ? "Deselect all shown" : "Select all shown",
      icon: <CheckCheck />,
      onSelect: () => toggle(visibleIds, !allShown),
    },
    { label: "Add to set", icon: <FolderPlus />, onSelect: () => setAddingToSet(true) },
    {
      label: `Already know${canMark.length > 0 ? ` (${canMark.length})` : ""}`,
      icon: <Check />,
      disabled: canMark.length === 0 || saving,
      onSelect: () => void run(() => markKnown(toRefs(canMark))),
    },
    ...(canUndo.length > 0
      ? [
          {
            label: `Undo known (${canUndo.length})`,
            icon: <Undo2 />,
            disabled: saving,
            onSelect: () => void run(() => undoKnown(toRefs(canUndo))),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-4 md:space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: "Library", href: "/cube-lab/algorithm-trainer/library" },
          { label: set.name },
        ]}
        title={set.name}
        description={set.description}
        className="mb-0"
        stretchActionsOnMobile
        actions={
          signedIn ? (
            <>
              <ExportSetMenu source={{ setSlug: set.slug }} />
              {!finished &&
                (focus && !focus.starterOnly ? (
                  <ButtonLink
                    href={practiceHref({ mode: "learn" })}
                    iconLeft={<BookOpen aria-hidden className="w-4 h-4" />}
                  >
                    Learn new
                  </ButtonLink>
                ) : (
                  <Button
                    onClick={() =>
                      void setFocus({ kind: "set", setId: set._id, starterOnly: false }, set.name)
                    }
                    iconLeft={<BookOpen aria-hidden className="w-4 h-4" />}
                  >
                    Learn this set
                  </Button>
                ))}
            </>
          ) : (
            <ExportSetMenu source={{ setSlug: set.slug }} />
          )
        }
      />

      {signedIn && (
        <SetSummaryCard
          counts={counts}
          focusLabel={focus ? (focus.starterOnly ? "Focus: starter cases" : "Focus") : undefined}
          actions={
            counts.started > 0 && (
              <ButtonLink
                variant="secondary"
                href={practiceHref({ mode: "revision", setSlug: set.slug })}
                iconLeft={<RotateCcw aria-hidden className="w-4 h-4" />}
              >
                Revise all {counts.started}
              </ButtonLink>
            )
          }
        />
      )}

      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex-1 min-w-0">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search cases…"
            aria-label="Search cases"
          />
        </div>
        <SelectMenu
          label="Filter cases"
          value={filter}
          onChange={setFilter}
          fullWidth={false}
          className="w-full sm:w-44"
          options={signedIn ? FILTERS : FILTERS.slice(0, 2)}
        />
      </div>

      {groups.length === 0 ? (
        <Card variant="static">
          <EmptyState
            icon={<Search />}
            title="No cases match"
            action={
              <Button
                variant="secondary"
                onClick={() => {
                  setSearch("");
                  setFilter("all");
                }}
              >
                Show all cases
              </Button>
            }
          />
        </Card>
      ) : (
        groups.map(([group, items]) => (
          <section key={group} aria-label={group}>
            <div className="flex items-center gap-3 mb-2">
              {signedIn && (
                <SelectBox
                  label={`Select all in ${group}`}
                  checked={items.every((c) => selected.has(c._id))}
                  onChange={(on) =>
                    toggle(
                      items.map((c) => c._id),
                      on,
                    )
                  }
                />
              )}
              <h2 className="type-card-title min-w-0 truncate">{group}</h2>
              <span className="type-caption ml-auto shrink-0">
                {signedIn
                  ? `${items.filter((c) => c.progress).length} of ${items.length} learned`
                  : `${items.length} cases`}
              </span>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {items.map((item) => (
                <CaseCard
                  key={item._id}
                  item={item}
                  href={caseHref(item.slug, set.slug)}
                  day={day}
                  signedIn={signedIn}
                  selected={selected.has(item._id)}
                  selecting={selected.size > 0}
                  onSelect={(on) => toggle([item._id], on)}
                />
              ))}
            </div>
          </section>
        ))
      )}

      {selected.size > 0 && (
        <SelectionBar
          count={selected.size}
          practiceLimit={MAX_PRACTICE_SELECTION}
          practiceHref={
            selected.size <= MAX_PRACTICE_SELECTION
              ? practiceHref({ mode: "custom", caseIds: [...selected] })
              : undefined
          }
          actions={selectionActions}
          onClear={clear}
        />
      )}
      {addingToSet && (
        <AddToSetDialog
          caseIds={[...selected]}
          onClose={() => setAddingToSet(false)}
          onAdded={clear}
        />
      )}
    </div>
  );
}

/** A checkbox with a finger-sized target, above any card-wide link. */
function SelectBox({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="relative z-10 -m-3 p-3 cursor-pointer">
      <Checkbox
        aria-label={label}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

interface CaseCardProps {
  item: SetCase;
  href: string;
  day: TrainerDay;
  signedIn: boolean;
  selected: boolean;
  /** Something is selected, so a tap adds to the selection instead of opening the case. */
  selecting: boolean;
  onSelect: (selected: boolean) => void;
}

function CaseCard({ item, href, day, signedIn, selected, selecting, onSelect }: CaseCardProps) {
  return (
    <div
      className={cardClasses({
        variant: "interactive",
        padding: "md",
        selected,
        className: "relative flex items-start gap-3",
      })}
    >
      {signedIn && (
        <SelectBox label={`Select ${item.name}`} checked={selected} onChange={onSelect} />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <Link
            href={href}
            onClick={(event) => {
              // Enter (detail 0) and new-tab clicks still open the case.
              const plainClick =
                event.detail > 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey;
              if (!selecting || !plainClick) return;
              event.preventDefault();
              onSelect(!selected);
            }}
            className="type-label truncate after:absolute after:inset-0 after:rounded-(--radius-card) focus-visible:outline-hidden focus-visible:after:outline-2 focus-visible:after:outline-(--focus-ring)"
          >
            {item.name}
          </Link>
          {item.isStarter && <Badge tone="accent">Starter</Badge>}
        </div>
        {signedIn && (
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
            <StageBadge stage={item.progress?.stage ?? "new"} />
            {item.progress && (
              <span className="type-caption">
                {item.progress.weakReason ?? `Review ${formatDue(item.progress.dueAt, day)}`}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

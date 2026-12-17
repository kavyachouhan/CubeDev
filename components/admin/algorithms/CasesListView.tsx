"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Layers, Pencil, Plus, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  Badge,
  Button,
  Card,
  ConfirmDeleteModal,
  EmptyState,
  IconButton,
  PageHeader,
  PaginationFooter,
  SearchInput,
  SelectMenu,
  SkeletonList,
  usePagination,
} from "@/components/ui";
import { useConfirmDelete } from "@/components/ui/useConfirmDelete";
import { AlgorithmsListView } from "./AlgorithmsListView";
import { EditCaseModal } from "./modals/EditCaseModal";
import { useAdminAction } from "./useAdminAction";

interface CaseTarget {
  caseId: Id<"algorithmCases">;
  caseName: string;
}

interface CasesListViewProps {
  setId: Id<"algorithmSets">;
  setName: string;
  /** Opens straight on this case's algorithms. */
  initialCase?: CaseTarget;
  onBack: () => void;
}

export function CasesListView({ setId, setName, initialCase, onBack }: CasesListViewProps) {
  const run = useAdminAction();
  const cases = useQuery(api.adminAlgorithms.listCases, { setId });
  const deleteCase = useMutation(api.adminAlgorithms.deleteCase);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "starter">("all");
  const [openCase, setOpenCase] = useState<CaseTarget | null>(initialCase ?? null);
  const [editing, setEditing] = useState<Id<"algorithmCases"> | "new" | null>(null);

  const removal = useConfirmDelete<{ _id: Id<"algorithmCases">; name: string }>(async (item) => {
    await run("delete_case", "Case deleted", () => deleteCase({ caseId: item._id }));
  });

  const query = search.trim().toLowerCase();
  const visible = (cases ?? []).filter(
    (item) =>
      (filter === "all" || item.effectiveStarter) &&
      `${item.caseName} ${item.effectiveGroup} ${item.recommended ?? ""}`
        .toLowerCase()
        .includes(query),
  );
  const pager = usePagination({ total: visible.length, pageSize: 25, resetKeys: [query, filter] });
  const editedCase = cases?.find((item) => item._id === editing);
  const slugsInUse = (except?: Id<"algorithmCases">) =>
    (cases ?? []).flatMap((item) => (item._id !== except && item.slug ? [item.slug] : []));

  const editor = editedCase && (
    <EditCaseModal
      caseItem={editedCase}
      setId={setId}
      slugsInUse={slugsInUse(editedCase._id)}
      onClose={() => setEditing(null)}
    />
  );

  if (openCase) {
    const current = cases?.find((item) => item._id === openCase.caseId);
    return (
      <>
        <AlgorithmsListView
          caseId={openCase.caseId}
          caseName={current?.caseName ?? openCase.caseName}
          setName={setName}
          onEditCase={() => setEditing(openCase.caseId)}
          // Opened from elsewhere on the page, so Back returns there.
          onBack={initialCase ? onBack : () => setOpenCase(null)}
        />
        {editor}
      </>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        back={{ onClick: onBack, label: "All sets" }}
        title={setName}
        description={cases ? `${cases.length} cases` : undefined}
        className="mb-0"
        stretchActionsOnMobile
        actions={
          <Button
            onClick={() => setEditing("new")}
            disabled={cases === undefined}
            iconLeft={<Plus aria-hidden className="w-4 h-4" />}
          >
            Add case
          </Button>
        }
      />
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex-1 min-w-0">
          <SearchInput
            placeholder="Search names, groups or moves…"
            aria-label="Search cases"
            value={search}
            onChange={setSearch}
          />
        </div>
        <SelectMenu
          label="Show"
          fullWidth={false}
          className="w-full sm:w-44"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All cases" },
            { value: "starter", label: "Starter only" },
          ]}
        />
      </div>

      {cases === undefined ? (
        <SkeletonList rows={6} />
      ) : visible.length === 0 ? (
        <Card variant="static">
          <EmptyState icon={<Layers />} title="No cases found" />
        </Card>
      ) : (
        <>
          <ul className="space-y-2">
            {pager.slice(visible).map((item) => (
              <Card as="li" key={item._id} variant="static" padding="md">
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="type-label">{item.caseName}</h3>
                      <Badge>{item.effectiveGroup}</Badge>
                      {item.effectiveStarter && <Badge tone="accent">Starter</Badge>}
                    </div>
                    {item.recommended ? (
                      <p className="type-time text-sm text-(--text-secondary) mt-1 wrap-break-word">
                        {item.recommended}
                      </p>
                    ) : (
                      <p className="text-sm text-(--error) mt-1 font-inter">
                        No recommended algorithm
                      </p>
                    )}
                    <p className="type-caption mt-1">
                      Difficulty {item.difficulty}/10, frequency {item.frequency}/5.{" "}
                      {item.learners === 0
                        ? "No learners yet."
                        : `${item.learners} learner${item.learners === 1 ? "" : "s"}, forgotten by ${item.forgotBy}.`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="flex-1 sm:flex-none"
                      onClick={() =>
                        setOpenCase({ caseId: item._id, caseName: item.caseName })
                      }
                    >
                      {item.algorithmCount} algorithm{item.algorithmCount === 1 ? "" : "s"}
                    </Button>
                    <IconButton
                      size="sm"
                      aria-label={`Edit ${item.caseName}`}
                      onClick={() => setEditing(item._id)}
                      icon={<Pencil />}
                    />
                    <IconButton
                      size="sm"
                      aria-label={`Delete ${item.caseName}`}
                      onClick={() => removal.request({ _id: item._id, name: item.caseName })}
                      icon={<Trash2 />}
                    />
                  </div>
                </div>
              </Card>
            ))}
          </ul>
          <PaginationFooter
            {...pager.footerProps}
            total={visible.length}
            itemLabel={visible.length === 1 ? "case" : "cases"}
          />
        </>
      )}

      {editing === "new" && (
        <EditCaseModal
          setId={setId}
          slugsInUse={slugsInUse()}
          onClose={() => setEditing(null)}
        />
      )}
      {editor}
      <ConfirmDeleteModal
        isOpen={removal.isOpen}
        onClose={removal.cancel}
        onConfirm={removal.confirm}
        isDeleting={removal.isDeleting}
        title="Delete case?"
        description="Are you sure you want to delete this case?"
        itemName={removal.target?.name}
        warning="This permanently deletes the case, its algorithms and everyone's progress on it."
        confirmLabel="Delete case"
      />
    </div>
  );
}

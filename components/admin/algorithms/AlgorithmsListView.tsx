"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { FileText, Pencil, Plus, Trash2 } from "lucide-react";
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
  SkeletonList,
} from "@/components/ui";
import { useConfirmDelete } from "@/components/ui/useConfirmDelete";
import { EditAlgorithmModal } from "./modals/EditAlgorithmModal";
import { useAdminAction } from "./useAdminAction";

interface AlgorithmsListViewProps {
  caseId: Id<"algorithmCases">;
  caseName: string;
  setName: string;
  onEditCase: () => void;
  onBack: () => void;
}

export function AlgorithmsListView({
  caseId,
  caseName,
  setName,
  onEditCase,
  onBack,
}: AlgorithmsListViewProps) {
  const run = useAdminAction();
  const algorithms = useQuery(api.adminAlgorithms.listAlgorithms, { caseId });
  const deleteAlgorithm = useMutation(api.adminAlgorithms.deleteAlgorithm);
  const [editing, setEditing] = useState<Id<"algorithms"> | "new" | null>(null);
  const edited = algorithms?.find((algorithm) => algorithm._id === editing);

  const removal = useConfirmDelete<{ _id: Id<"algorithms">; notation: string }>(async (item) => {
    await run("delete_algorithm", "Algorithm deleted", () =>
      deleteAlgorithm({ algorithmId: item._id }),
    );
  });

  return (
    <div className="space-y-4">
      <PageHeader
        back={{ onClick: onBack, label: "Back" }}
        title={caseName}
        description={setName}
        className="mb-0"
        stretchActionsOnMobile
        actions={
          <>
            <Button
              variant="secondary"
              onClick={onEditCase}
              iconLeft={<Pencil aria-hidden className="w-4 h-4" />}
            >
              Edit case
            </Button>
            <Button
              onClick={() => setEditing("new")}
              iconLeft={<Plus aria-hidden className="w-4 h-4" />}
            >
              Add algorithm
            </Button>
          </>
        }
      />

      {algorithms === undefined ? (
        <SkeletonList rows={3} />
      ) : algorithms.length === 0 ? (
        <Card variant="static">
          <EmptyState
            icon={<FileText />}
            title="No algorithms yet"
            description="Learners can't practise this case properly until it has one."
          />
        </Card>
      ) : (
        <ul className="space-y-2">
          {algorithms.map((algorithm) => (
            <Card as="li" key={algorithm._id} variant="static" padding="md">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="type-time text-base wrap-break-word">{algorithm.notation}</p>
                  <div className="flex flex-wrap items-center gap-2 mt-1.5">
                    {algorithm.isDefault && <Badge tone="primary">Recommended</Badge>}
                    <span className="type-caption">
                      {algorithm.moveCount} moves, used by {algorithm.usedBy}{" "}
                      {algorithm.usedBy === 1 ? "learner" : "learners"}
                    </span>
                  </div>
                  {algorithm.fingerTricks && (
                    <p className="type-caption mt-1">{algorithm.fingerTricks}</p>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <IconButton
                    size="sm"
                    aria-label={`Edit ${algorithm.notation}`}
                    onClick={() => setEditing(algorithm._id)}
                    icon={<Pencil />}
                  />
                  {/* A case always keeps one algorithm. */}
                  {algorithms.length > 1 && (
                    <IconButton
                      size="sm"
                      aria-label={`Delete ${algorithm.notation}`}
                      onClick={() => removal.request(algorithm)}
                      icon={<Trash2 />}
                    />
                  )}
                </div>
              </div>
            </Card>
          ))}
        </ul>
      )}

      {editing === "new" && (
        <EditAlgorithmModal
          caseId={caseId}
          isFirst={algorithms?.length === 0}
          onClose={() => setEditing(null)}
        />
      )}
      {edited && (
        <EditAlgorithmModal
          caseId={caseId}
          algorithm={edited}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmDeleteModal
        isOpen={removal.isOpen}
        onClose={removal.cancel}
        onConfirm={removal.confirm}
        isDeleting={removal.isDeleting}
        title="Delete algorithm?"
        description="Are you sure you want to delete this algorithm?"
        itemName={removal.target?.notation}
        warning="Learners who use it are moved to the recommended algorithm."
        confirmLabel="Delete algorithm"
      />
    </div>
  );
}

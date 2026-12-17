"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ChevronRight, Folder, FolderPlus } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { CardIcon, Modal, SkeletonList, Spinner, useToast } from "@/components/ui";
import { logger } from "@/lib/logger";
import CreateSetModal from "./CreateSetModal";

interface AddToSetDialogProps {
  caseIds: Id<"algorithmCases">[];
  onClose: () => void;
  onAdded?: () => void;
}

const ROW =
  "w-full min-h-14 flex items-center gap-3 px-2 py-2 rounded-(--radius-control) text-left hover:bg-(--surface-elevated) transition-colors focus-visible:outline-2 focus-visible:outline-(--focus-ring) disabled:opacity-60";

/** Adds library cases to one of the user's sets, or to a new one. Mount to open. */
export default function AddToSetDialog({ caseIds, onClose, onAdded }: AddToSetDialogProps) {
  const toast = useToast();
  const sets = useQuery(api.algorithms.listCustomSets);
  const addCases = useMutation(api.algorithms.addCasesToCustomSet);
  const [creating, setCreating] = useState(false);
  const [savingId, setSavingId] = useState<Id<"customAlgorithmSets"> | null>(null);

  const finish = () => {
    onAdded?.();
    onClose();
  };

  const add = async (setId: Id<"customAlgorithmSets">, name: string) => {
    setSavingId(setId);
    try {
      const { added } = await addCases({ setId, caseIds });
      if (added === 0) toast.info(`Already in ${name}`);
      else toast.success(`Added ${added} to ${name}`);
      finish();
    } catch (error) {
      logger.error("custom_set.add_cases_failed", { error: String(error) });
      toast.error("Couldn't add to the set. Please try again.");
      setSavingId(null);
    }
  };

  if (creating) {
    return (
      <CreateSetModal
        caseIds={caseIds}
        onClose={() => setCreating(false)}
        onCreated={finish}
      />
    );
  }

  return (
    <Modal open onClose={onClose} size="md" mobile="sheet">
      <Modal.Header
        title="Add to set"
        description={`${caseIds.length} algorithm${caseIds.length === 1 ? "" : "s"}. Progress stays the same in every set.`}
      />
      <Modal.Body className="space-y-1">
        <button type="button" className={ROW} onClick={() => setCreating(true)} data-autofocus>
          <CardIcon>
            <FolderPlus aria-hidden />
          </CardIcon>
          <span className="type-label">New set</span>
        </button>
        {sets === undefined ? (
          <SkeletonList rows={3} />
        ) : (
          sets.map((set) => (
            <button
              key={set._id}
              type="button"
              className={ROW}
              disabled={savingId !== null}
              onClick={() => void add(set._id, set.name)}
            >
              <CardIcon tone="neutral">
                <Folder aria-hidden />
              </CardIcon>
              <span className="type-label min-w-0 flex-1 truncate">{set.name}</span>
              {savingId === set._id ? (
                <Spinner size="sm" />
              ) : (
                <ChevronRight aria-hidden className="w-4 h-4 shrink-0 text-(--text-muted)" />
              )}
            </button>
          ))
        )}
      </Modal.Body>
    </Modal>
  );
}

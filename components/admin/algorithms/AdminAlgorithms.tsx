"use client";

import { useState } from "react";
import { useConvex, useMutation, useQuery } from "convex/react";
import { BookOpen, Download, Plus, Upload } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  Button,
  CollapsibleCard,
  ConfirmDeleteModal,
  EmptyState,
  SearchInput,
  SkeletonCard,
  useCollapsed,
} from "@/components/ui";
import { useConfirmDelete } from "@/components/ui/useConfirmDelete";
import type { HealthIssue } from "@/lib/algorithms/catalog-health";
import { downloadText } from "@/lib/algorithms/export-set";
import { AlgorithmAnalytics } from "./AlgorithmAnalytics";
import { AlgorithmSetCard } from "./AlgorithmSetCard";
import { CasesListView } from "./CasesListView";
import { CatalogHealth } from "./CatalogHealth";
import { EditSetModal } from "./modals/EditSetModal";
import { ImportModal } from "./modals/ImportModal";
import { useAdminAction } from "./useAdminAction";

interface CaseLocation {
  setId: Id<"algorithmSets">;
  setName: string;
  caseId?: Id<"algorithmCases">;
  caseName?: string;
}

/** Goes to a case's algorithms from anywhere on the page. */
export type OpenCase = (location: CaseLocation) => void;

export default function AdminAlgorithms() {
  const convex = useConvex();
  const run = useAdminAction();
  // Live, so a saved change shows straight away.
  const sets = useQuery(api.adminAlgorithms.listSets, {});
  const deleteSet = useMutation(api.adminAlgorithms.deleteSet);

  const [search, setSearch] = useState("");
  const [location, setLocation] = useState<CaseLocation | null>(null);
  const [editing, setEditing] = useState<Id<"algorithmSets"> | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [issues, setIssues] = useState<HealthIssue[] | null>(null);
  const analyticsPanel = useCollapsed("admin-algorithms-analytics", true);
  const healthPanel = useCollapsed("admin-algorithms-health", true);
  const setsPanel = useCollapsed("admin-algorithms-sets", true);

  const removal = useConfirmDelete<{ _id: Id<"algorithmSets">; name: string }>(async (set) => {
    await run("delete_set", "Set deleted", () => deleteSet({ setId: set._id }));
  });

  const exportCatalog = async () => {
    setExporting(true);
    await run("export", "Catalog exported", async () => {
      const catalog = await convex.query(api.adminAlgorithms.getCatalog, {});
      const date = new Date().toISOString().slice(0, 10);
      downloadText(
        JSON.stringify(catalog, null, 2),
        `cubedev-algorithm-catalog-${date}.json`,
        "json",
      );
    });
    setExporting(false);
  };

  if (location) {
    return (
      <div className="min-h-full p-3 sm:p-4 md:p-6 lg:p-8">
        <CasesListView
          setId={location.setId}
          setName={location.setName}
          initialCase={
            location.caseId && location.caseName
              ? { caseId: location.caseId, caseName: location.caseName }
              : undefined
          }
          onBack={() => setLocation(null)}
        />
      </div>
    );
  }

  const query = search.trim().toLowerCase();
  const visible = sets?.filter((set) =>
    `${set.name} ${set.category}`.toLowerCase().includes(query),
  );
  const editedSet = sets?.find((set) => set._id === editing);

  return (
    <div className="min-h-full p-3 sm:p-4 md:p-6 lg:p-8 space-y-4 sm:space-y-6">
      <CollapsibleCard title="Learning" variant="static" {...analyticsPanel}>
        <AlgorithmAnalytics onOpenCase={setLocation} />
      </CollapsibleCard>

      <CollapsibleCard title="Catalog health" variant="static" {...healthPanel}>
        <CatalogHealth
          issues={issues}
          onChecked={setIssues}
          sets={sets ?? []}
          onOpenCase={setLocation}
        />
      </CollapsibleCard>

      <CollapsibleCard
        title={`Algorithm sets${sets ? ` (${sets.length})` : ""}`}
        variant="static"
        stackActions
        {...setsPanel}
        actions={
          <div className="flex flex-1 gap-2 *:flex-1 sm:*:flex-none">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void exportCatalog()}
              loading={exporting}
              iconLeft={<Download aria-hidden className="w-4 h-4" />}
            >
              Export
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setImporting(true)}
              iconLeft={<Upload aria-hidden className="w-4 h-4" />}
            >
              Import
            </Button>
            <Button
              size="sm"
              onClick={() => setEditing("new")}
              iconLeft={<Plus aria-hidden className="w-4 h-4" />}
            >
              Add set
            </Button>
          </div>
        }
      >
        <SearchInput
          placeholder="Search sets by name or category…"
          aria-label="Search sets by name or category"
          value={search}
          onChange={setSearch}
          className="mb-4"
        />
        {visible === undefined ? (
          <div className="grid md:grid-cols-2 gap-3 sm:gap-4">
            {Array.from({ length: 4 }, (_, index) => (
              <SkeletonCard key={index} lines={4} />
            ))}
          </div>
        ) : visible.length > 0 ? (
          <div className="grid md:grid-cols-2 gap-3 sm:gap-4">
            {visible.map((set) => (
              <AlgorithmSetCard
                key={set._id}
                set={set}
                onEdit={() => setEditing(set._id)}
                onDelete={() => removal.request({ _id: set._id, name: set.name })}
                onViewCases={() => setLocation({ setId: set._id, setName: set.name })}
              />
            ))}
          </div>
        ) : (
          <EmptyState icon={<BookOpen />} title="No algorithm sets found" />
        )}
      </CollapsibleCard>

      {editing === "new" && <EditSetModal onClose={() => setEditing(null)} isNew />}
      {editedSet && <EditSetModal set={editedSet} onClose={() => setEditing(null)} />}
      {importing && <ImportModal onClose={() => setImporting(false)} />}
      <ConfirmDeleteModal
        isOpen={removal.isOpen}
        onClose={removal.cancel}
        onConfirm={removal.confirm}
        isDeleting={removal.isDeleting}
        title="Delete algorithm set?"
        description="Are you sure you want to delete this algorithm set?"
        itemName={removal.target?.name}
        warning="This permanently deletes the set, its cases and algorithms, and everyone's progress on them."
        confirmLabel="Delete set"
      />
    </div>
  );
}

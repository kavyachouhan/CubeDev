"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Search } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Modal,
  PaginationFooter,
  SearchInput,
  SelectMenu,
  SkeletonList,
  usePagination,
  useToast,
} from "@/components/ui";
import { logger } from "@/lib/logger";

interface AddCasesModalProps {
  setId: Id<"customAlgorithmSets">;
  existingCaseIds: Id<"algorithmCases">[];
  onClose: () => void;
}

/** Picks library cases for a custom set. Mount to open; the library loads only then. */
export default function AddCasesModal({ setId, existingCaseIds, onClose }: AddCasesModalProps) {
  const toast = useToast();
  const cases = useQuery(api.algorithms.getAllCasesForCustomSets);
  const addCases = useMutation(api.algorithms.addCasesToCustomSet);
  const [search, setSearch] = useState("");
  const [source, setSource] = useState("all");
  const [selected, setSelected] = useState<ReadonlySet<Id<"algorithmCases">>>(new Set());
  const [saving, setSaving] = useState(false);

  const existing = new Set(existingCaseIds);
  const sources = [...new Map((cases ?? []).map((c) => [c.setId, c.setName]))];
  const query = search.trim().toLowerCase();
  const visible = (cases ?? []).filter(
    (c) =>
      (source === "all" || c.setId === source) &&
      `${c.caseName} ${c.setName} ${c.defaultAlgorithm}`.toLowerCase().includes(query),
  );
  const pager = usePagination({
    total: visible.length,
    pageSize: 20,
    resetKeys: [query, source],
  });

  const toggle = (id: Id<"algorithmCases">, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const submit = async () => {
    setSaving(true);
    try {
      const { added } = await addCases({ setId, caseIds: [...selected] });
      toast.success(`Added ${added} algorithm${added === 1 ? "" : "s"}`);
      onClose();
    } catch (error) {
      logger.error("custom_set.add_cases_failed", { error: String(error) });
      toast.error("Couldn't add to the set. Please try again.");
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} size="xl" mobile="fullscreen">
      <Modal.Header title="Add from the library" />
      <Modal.Body className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1 min-w-0">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search names or notation…"
              aria-label="Search cases"
              data-autofocus
            />
          </div>
          <SelectMenu
            label="Set"
            value={source}
            onChange={setSource}
            fullWidth={false}
            className="w-full sm:w-44"
            options={[
              { value: "all", label: "All sets" },
              ...sources.map(([value, label]) => ({ value: value as string, label })),
            ]}
          />
        </div>

        {cases === undefined ? (
          <SkeletonList rows={6} />
        ) : visible.length === 0 ? (
          <EmptyState icon={<Search />} title="No cases match" />
        ) : (
          <>
            <ul className="divide-y divide-(--border)">
              {pager.slice(visible).map((item) => {
                const inSet = existing.has(item._id);
                return (
                  <li key={item._id} className="flex items-start justify-between gap-3 py-2.5">
                    <Checkbox
                      className="min-w-0 flex-1"
                      checked={inSet || selected.has(item._id)}
                      disabled={inSet}
                      onChange={(e) => toggle(item._id, e.target.checked)}
                      label={item.caseName}
                      description={item.defaultAlgorithm}
                    />
                    <Badge tone={inSet ? "success" : "neutral"}>
                      {inSet ? "In set" : item.setName}
                    </Badge>
                  </li>
                );
              })}
            </ul>
            <PaginationFooter
              {...pager.footerProps}
              total={visible.length}
              itemLabel={visible.length === 1 ? "case" : "cases"}
            />
          </>
        )}
      </Modal.Body>
      <Modal.Footer start={<p className="type-caption">{selected.size} selected</p>}>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          onClick={() => void submit()}
          disabled={selected.size === 0}
          loading={saving}
          loadingText="Adding…"
        >
          Add to set
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

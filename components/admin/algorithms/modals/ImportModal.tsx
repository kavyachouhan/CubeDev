"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Upload } from "lucide-react";
import { api } from "@/convex/_generated/api";
import {
  Alert,
  Button,
  ImportSource,
  Modal,
  ProgressBar,
  ProgressLabel,
  SwitchRow,
} from "@/components/ui";
import type { FunctionReturnType } from "convex/server";
import { catalogBatches, parseCatalogFile, type CatalogFile } from "@/lib/algorithms/catalog-file";
import { logger } from "@/lib/logger";

const PLACEHOLDER = `{
  "sets": [...],
  "cases": [...],
  "algorithms": [...]
}`;
const SHOWN_ERRORS = 8;
const SHOWN_REMOVALS = 8;

interface ImportOutcome {
  created: number;
  updated: number;
  errors: string[];
  /** False when a request failed part-way. */
  complete: boolean;
  /** Set when "Replace" was on and the import completed. */
  removed?: { cases: number; algorithms: number };
}

/** What a file says its sets contain, for "Replace". */
function replaceArgs(file: CatalogFile) {
  return {
    cases: file.cases.map(({ setSlug, setName, caseName, slug }) => ({ setSlug, setName, caseName, slug })),
    algorithms: file.algorithms.map(({ setSlug, setName, caseSlug, caseName, notation }) => ({
      setSlug,
      setName,
      caseSlug,
      caseName,
      notation,
    })),
  };
}

function read(text: string): { file?: CatalogFile; error?: string } {
  if (!text.trim()) return {};
  try {
    return { file: parseCatalogFile(text) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "This file can't be read." };
  }
}

/** Adds or updates library sets, cases and algorithms from a file. Mount to open. */
export function ImportModal({ onClose }: { onClose: () => void }) {
  const importBatch = useMutation(api.adminAlgorithms.importCatalogBatch);
  const applyReplace = useMutation(api.adminAlgorithms.applyReplace);
  const [text, setText] = useState("");
  const [replace, setReplace] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const { file, error } = useMemo(() => read(text), [text]);
  const replacement = useMemo(() => (file ? replaceArgs(file) : null), [file]);
  // Only while choosing: once the import starts, the preview would change under the user.
  const plan = useQuery(
    api.adminAlgorithms.previewReplace,
    replace && replacement && !progress && !outcome ? replacement : "skip",
  );
  const removals = plan ? plan.cases.length + plan.algorithms.length : 0;

  const submit = async () => {
    if (!file) return;
    const batches = catalogBatches(file);
    const result: ImportOutcome = { created: 0, updated: 0, errors: [], complete: true };
    setOutcome(null);
    setProgress({ done: 0, total: batches.length });
    try {
      // In order: cases need their set to exist, and algorithms their case.
      for (const [index, batch] of batches.entries()) {
        const { errors, ...counts } = await importBatch(batch);
        for (const { created, updated } of Object.values(counts)) {
          result.created += created;
          result.updated += updated;
        }
        result.errors.push(...errors);
        setProgress({ done: index + 1, total: batches.length });
      }
      // Only after everything is imported, so the file's own algorithms exist.
      if (replace && replacement) {
        const { casesRemoved, algorithmsRemoved, skipped } = await applyReplace(replacement);
        result.removed = { cases: casesRemoved, algorithms: algorithmsRemoved };
        result.errors.push(...skipped);
      }
    } catch (failure) {
      logger.error("admin_algorithms.import_failed", { error: String(failure) });
      result.complete = false;
    }
    setProgress(null);
    setOutcome(result);
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      mobile="fullscreen"
      dismissible={progress === null}
      closeOnBackdrop={false}
    >
      <Modal.Header
        title="Import catalog"
        description={
          replace
            ? "Adds and updates what's in the file, then removes what isn't from the sets it covers."
            : "Adds new sets, cases and algorithms, and updates ones that already exist. Nothing is deleted."
        }
      />
      <Modal.Body className="space-y-4">
        <ImportSource
          label="Catalog data"
          placeholder={PLACEHOLDER}
          extensions={[".json"]}
          value={text}
          onChange={(value) => {
            setText(value);
            setOutcome(null);
          }}
          disabled={progress !== null}
        />

        {error && <Alert tone="error">{error}</Alert>}
        {file && !outcome && !progress && (
          <Alert tone="success" title="Ready to import">
            {file.sets.length} sets, {file.cases.length} cases and {file.algorithms.length}{" "}
            algorithms.
          </Alert>
        )}
        {file && !outcome && (
          <SwitchRow
            label="Replace"
            description="For each set the file has cases for, remove the cases and algorithms the file doesn't include. Use it with a complete, reviewed file."
            checked={replace}
            onChange={setReplace}
            disabled={progress !== null || file.cases.length === 0}
            disabledReason={file.cases.length === 0 ? "This file has no cases." : undefined}
          />
        )}
        {replace && file && !outcome && !progress && plan && (
          <ReplacePreview plan={plan} />
        )}
        {progress && (
          <div role="status">
            <ProgressLabel value={`${progress.done} / ${progress.total}`}>Importing</ProgressLabel>
            <ProgressBar value={progress.done} max={progress.total} label="Import progress" />
          </div>
        )}
        {outcome && (
          <Alert
            tone={!outcome.complete ? "error" : outcome.errors.length > 0 ? "warning" : "success"}
            title={outcome.complete ? "Import finished" : "The import stopped part-way"}
          >
            <p>
              {outcome.created} created, {outcome.updated} updated.
              {outcome.removed &&
                ` ${outcome.removed.cases} cases and ${outcome.removed.algorithms} algorithms removed.`}
              {!outcome.complete && " It's safe to import the same file again."}
            </p>
            {outcome.errors.length > 0 && (
              <ul className="mt-2 space-y-0.5">
                {outcome.errors.slice(0, SHOWN_ERRORS).map((message, index) => (
                  <li key={index} className="wrap-break-word">
                    {message}
                  </li>
                ))}
                {outcome.errors.length > SHOWN_ERRORS && (
                  <li>and {outcome.errors.length - SHOWN_ERRORS} more</li>
                )}
              </ul>
            )}
          </Alert>
        )}

        <section className="rounded-(--radius-panel) bg-(--surface-elevated) border border-(--border) p-3">
          <h3 className="type-overline mb-2">What this accepts</h3>
          <p className="type-body">
            A file from Export on this page, including older ones. Items are matched by slug, then
            by name. New sets without a published setting start as drafts. Run Catalog health
            afterwards to check the algorithms.
          </p>
        </section>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose} disabled={progress !== null}>
          {outcome?.complete ? "Close" : "Cancel"}
        </Button>
        <Button
          onClick={() => void submit()}
          disabled={!file || outcome?.complete === true || (replace && plan === undefined)}
          loading={progress !== null}
          loadingText="Importing…"
          iconLeft={<Upload aria-hidden className="w-4 h-4" />}
        >
          {replace && removals > 0 ? `Import and remove ${removals}` : "Import"}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

type ReplacePlan = NonNullable<FunctionReturnType<typeof api.adminAlgorithms.previewReplace>>;

/** What "Replace" would remove, and who it affects, before anything changes. */
function ReplacePreview({ plan }: { plan: ReplacePlan }) {
  const total = plan.cases.length + plan.algorithms.length;
  if (total === 0) {
    return (
      <Alert tone="info" title="Nothing to remove">
        {plan.sets.join(", ")} already contain only what this file has.
      </Alert>
    );
  }
  const movedLearners = plan.algorithms.reduce((sum, a) => sum + a.learners, 0);
  const lostLearners = plan.cases.reduce((sum, c) => sum + c.learners, 0);
  const items = [
    ...plan.cases.map((c) => ({ id: c.id, text: `${c.setName} ${c.caseName}: the whole case` })),
    ...plan.algorithms.map((a) => ({ id: a.id, text: `${a.setName} ${a.caseName}: ${a.notation}` })),
  ];
  return (
    <Alert tone="warning" title={`After importing, ${total} items will be removed from ${plan.sets.join(", ")}`}>
      <p>
        {plan.algorithms.length} algorithms and {plan.cases.length} cases aren&apos;t in this file.
        {movedLearners > 0 &&
          ` ${movedLearners} learner${movedLearners === 1 ? "" : "s"} using a removed algorithm will move to the case's recommended one.`}
        {lostLearners > 0 &&
          ` ${lostLearners} learner${lostLearners === 1 ? "" : "s"} will lose their progress on removed cases.`}
      </p>
      <ul className="mt-2 space-y-0.5">
        {items.slice(0, SHOWN_REMOVALS).map((item) => (
          <li key={item.id} className="wrap-break-word type-time text-sm">
            {item.text}
          </li>
        ))}
        {items.length > SHOWN_REMOVALS && <li>and {items.length - SHOWN_REMOVALS} more</li>}
      </ul>
    </Alert>
  );
}

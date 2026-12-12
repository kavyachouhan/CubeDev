"use client";

import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { Upload } from "lucide-react";
import { api } from "@/convex/_generated/api";
import {
  Alert,
  Button,
  ImportSource,
  Modal,
  ProgressBar,
  ProgressLabel,
} from "@/components/ui";
import { catalogBatches, parseCatalogFile, type CatalogFile } from "@/lib/algorithms/catalog-file";
import { logger } from "@/lib/logger";

const PLACEHOLDER = `{
  "sets": [...],
  "cases": [...],
  "algorithms": [...]
}`;
const SHOWN_ERRORS = 8;

interface ImportOutcome {
  created: number;
  updated: number;
  errors: string[];
  /** False when a request failed part-way. */
  complete: boolean;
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
  const [text, setText] = useState("");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const { file, error } = useMemo(() => read(text), [text]);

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
        description="Adds new sets, cases and algorithms, and updates ones that already exist. Nothing is deleted."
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
          disabled={!file || outcome?.complete === true}
          loading={progress !== null}
          loadingText="Importing…"
          iconLeft={<Upload aria-hidden className="w-4 h-4" />}
        >
          Import
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

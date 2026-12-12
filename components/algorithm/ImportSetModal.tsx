"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Download, Upload } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Alert, Button, Field, ImportSource, Input, Modal, useToast } from "@/components/ui";
import { downloadText, TEMPLATE_CSV } from "@/lib/algorithms/export-set";
import { matchLibrary, parseSetFile, type ParsedSet } from "@/lib/algorithms/import-set";
import { logger } from "@/lib/logger";

interface ImportSetModalProps {
  onClose: () => void;
  onImported: (setId: Id<"customAlgorithmSets">) => void;
}

const PLACEHOLDER = `T Perm: R U R' U' R' F R2 U' R' U' R U R' F'
Sune: R U R' U R U2 R'`;

const FORMATS = [
  ["Text", "one algorithm per line, as Name: moves. The name is optional"],
  ["Spreadsheet", "CSV or tab-separated, with columns such as name, notation and notes"],
  ["JSON", "a list with name and notation (or alg, algorithm, moves), or names mapped to moves"],
  ["CubeDev", "any set exported from the trainer"],
];

/** How many problem rows to list before summarising the rest. */
const SHOWN_PROBLEMS = 5;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function read(text: string): { parsed?: ParsedSet; error?: string } {
  if (!text.trim()) return {};
  try {
    return { parsed: parseSetFile(text) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "This file can't be read." };
  }
}

/** Creates a set from a file or pasted text. Mount to open. */
export default function ImportSetModal({ onClose, onImported }: ImportSetModalProps) {
  const toast = useToast();
  const library = useQuery(api.algorithms.getAllCasesForCustomSets);
  const importSet = useMutation(api.algorithms.importCustomSet);
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string>();
  // Undefined until the user types one, so a suggested name can follow the file.
  const [typedName, setTypedName] = useState<string>();
  const [saving, setSaving] = useState(false);

  const { parsed, error } = useMemo(() => read(text), [text]);
  const matched = useMemo(
    () => (parsed && library ? matchLibrary(parsed, library) : null),
    [parsed, library],
  );
  const suggestedName = parsed?.name ?? fileName?.replace(/\.[^.]+$/, "") ?? "";
  const name = typedName ?? suggestedName.slice(0, 100);
  const ready = matched ? matched.caseIds.length + matched.custom.length : 0;

  const submit = async () => {
    if (!matched || ready === 0 || !name.trim()) return;
    setSaving(true);
    try {
      const { setId } = await importSet({
        data: {
          name,
          description: parsed?.description,
          caseIds: matched.caseIds,
          customAlgorithms: matched.custom.map(({ name: algName, notation, notes }) => ({
            name: algName,
            notation,
            notes,
          })),
        },
      });
      toast.success(`Imported ${plural(ready, "algorithm")}`);
      onClose();
      onImported(setId);
    } catch (failure) {
      logger.error("custom_set.import_failed", { error: String(failure) });
      toast.error("Couldn't import the set. Please try again.");
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      mobile="fullscreen"
      dismissible={!saving}
      closeOnBackdrop={false}
    >
      <Modal.Header
        title="Import Algorithm Set"
        description="Bring algorithms from a spreadsheet, a list, another app or a CubeDev export."
      />
      <Modal.Body className="space-y-4">
        <ImportSource
          label="Algorithms"
          placeholder={PLACEHOLDER}
          extensions={[".txt", ".json", ".csv", ".tsv"]}
          value={text}
          onChange={(value, file) => {
            setText(value);
            if (file) setFileName(file);
          }}
          disabled={saving}
        />

        {error && (
          <Alert tone="error" title="Can't import this yet">
            {error}
          </Alert>
        )}

        {parsed && !matched && <Alert tone="info">Checking against the library…</Alert>}

        {parsed && matched && (
          <>
            {ready > 0 ? (
              <Alert tone="success" title={`${plural(ready, "algorithm")} ready to import`}>
                Read as {parsed.format}.
                {matched.caseIds.length > 0 &&
                  ` ${matched.caseIds.length} already in the library, so ${matched.caseIds.length === 1 ? "it keeps its" : "they keep their"} progress.`}
                {matched.custom.length > 0 && ` ${matched.custom.length} will be added as your own.`}
              </Alert>
            ) : (
              <Alert tone="error" title="Nothing to import">
                The cases in this file are no longer in the library.
              </Alert>
            )}
            {(parsed.skipped.length > 0 || (matched.missing > 0 && ready > 0)) && (
              <Alert
                tone="warning"
                title={`${plural(parsed.skipped.length + matched.missing, "row")} will be left out`}
              >
                <ul className="space-y-0.5">
                  {parsed.skipped.slice(0, SHOWN_PROBLEMS).map((row, index) => (
                    <li key={index} className="wrap-break-word">
                      {row.where}: {row.reason}
                    </li>
                  ))}
                  {parsed.skipped.length > SHOWN_PROBLEMS && (
                    <li>and {parsed.skipped.length - SHOWN_PROBLEMS} more</li>
                  )}
                  {matched.missing > 0 && (
                    <li>{plural(matched.missing, "case")} no longer in the library</li>
                  )}
                </ul>
              </Alert>
            )}
            {ready > 0 && (
              <Field label="Set name" required>
                <Input
                  value={name}
                  onChange={(event) => setTypedName(event.target.value)}
                  placeholder="e.g. Back-slot F2L"
                  maxLength={100}
                  disabled={saving}
                />
              </Field>
            )}
          </>
        )}

        <section className="rounded-(--radius-panel) bg-(--surface-elevated) border border-(--border) p-3">
          <h3 className="type-overline mb-2">What CubeDev expects</h3>
          <ul className="space-y-1 text-sm text-(--text-secondary) font-inter list-disc pl-4">
            {FORMATS.map(([label, description]) => (
              <li key={label}>
                <strong className="text-(--text-primary)">{label}:</strong> {description}
              </li>
            ))}
          </ul>
          <p className="type-caption mt-2">
            Use standard notation, such as R U&apos; F2 r M x. Brackets and repeats like (R U
            R&apos; U&apos;)3 are fine.
          </p>
          <Button
            size="sm"
            variant="secondary"
            className="mt-3"
            onClick={() => downloadText(TEMPLATE_CSV, "algorithm-set-template.csv", "csv")}
            iconLeft={<Download aria-hidden className="w-4 h-4" />}
          >
            Download template
          </Button>
        </section>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button
          onClick={() => void submit()}
          disabled={ready === 0 || !name.trim()}
          loading={saving}
          loadingText="Importing…"
          iconLeft={<Upload aria-hidden className="w-4 h-4" />}
        >
          {ready > 0 ? `Import ${ready}` : "Import"}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

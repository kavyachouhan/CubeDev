"use client";

import { useId, useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { Alert, Button, Checkbox, Field, Input, Modal, Textarea } from "@/components/ui";
import { normalizeNotation } from "@/lib/algorithms/import-set";
import { useAdminAction } from "../useAdminAction";

interface EditAlgorithmModalProps {
  caseId: Id<"algorithmCases">;
  /** Omit to add a new one. */
  algorithm?: Doc<"algorithms">;
  /** The case has no algorithm yet, so this one will be recommended. */
  isFirst?: boolean;
  onClose: () => void;
}

/** Mount to open. */
export function EditAlgorithmModal({
  caseId,
  algorithm,
  isFirst = false,
  onClose,
}: EditAlgorithmModalProps) {
  const formId = useId();
  const run = useAdminAction();
  const createAlgorithm = useMutation(api.adminAlgorithms.createAlgorithm);
  const updateAlgorithm = useMutation(api.adminAlgorithms.updateAlgorithm);
  const [notation, setNotation] = useState(algorithm?.notation ?? "");
  const [fingerTricks, setFingerTricks] = useState(algorithm?.fingerTricks ?? "");
  const [isDefault, setIsDefault] = useState(algorithm?.isDefault ?? isFirst);
  const [saving, setSaving] = useState(false);

  const moves = normalizeNotation(notation);
  const moveCount = moves?.split(" ").length;
  const mustStayRecommended = isFirst || algorithm?.isDefault === true;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!notation.trim() || saving) return;
    setSaving(true);
    const saved = await run(
      "save_algorithm",
      algorithm ? "Algorithm saved" : "Algorithm added",
      () =>
        algorithm
          ? updateAlgorithm({
              algorithmId: algorithm._id,
              notation,
              moveCount,
              fingerTricks,
              isDefault,
            })
          : createAlgorithm({
              caseId,
              notation,
              moveCount,
              fingerTricks: fingerTricks.trim() || undefined,
              isDefault,
            }),
    );
    if (saved) onClose();
    else setSaving(false);
  };

  return (
    <Modal open onClose={onClose} size="lg" mobile="fullscreen">
      <Modal.Header title={algorithm ? "Edit algorithm" : "Add algorithm"} />
      <Modal.Body>
        <form id={formId} onSubmit={submit} className="space-y-4">
          <Field
            label="Moves"
            required
            aside={moveCount ? `${moveCount} move${moveCount === 1 ? "" : "s"}` : undefined}
          >
            <Textarea
              value={notation}
              onChange={(event) => setNotation(event.target.value)}
              placeholder="R U R' U R U2 R'"
              rows={2}
              maxLength={500}
              className="type-time text-sm! resize-none"
              data-autofocus
            />
          </Field>
          {notation.trim() && !moves && (
            <Alert tone="warning">
              This isn&apos;t standard notation, so the cube preview won&apos;t work.
            </Alert>
          )}
          <Field label="Finger tricks" hint="Shown to learners under the moves.">
            <Input
              value={fingerTricks}
              onChange={(event) => setFingerTricks(event.target.value)}
              placeholder="e.g. Push U with the right index finger"
            />
          </Field>
          <Checkbox
            label="Recommended"
            description={
              mustStayRecommended
                ? "Every case needs one. To change it, recommend another algorithm."
                : "Replaces the current one. Learners who already chose an algorithm keep theirs."
            }
            checked={isDefault}
            disabled={mustStayRecommended}
            onChange={(event) => setIsDefault(event.target.checked)}
          />
        </form>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button
          type="submit"
          form={formId}
          disabled={!notation.trim()}
          loading={saving}
          loadingText="Saving…"
        >
          {algorithm ? "Save" : "Add algorithm"}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

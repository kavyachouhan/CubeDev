"use client";

import { useId, useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button, Field, Input, Modal, Textarea, useToast } from "@/components/ui";
import { logger } from "@/lib/logger";

interface CreateSetModalProps {
  /** Cases the new set starts with. */
  caseIds?: Id<"algorithmCases">[];
  onClose: () => void;
  onCreated: (setId: Id<"customAlgorithmSets">) => void;
}

/** Mount to open. */
export default function CreateSetModal({ caseIds = [], onClose, onCreated }: CreateSetModalProps) {
  const toast = useToast();
  const formId = useId();
  const createSet = useMutation(api.algorithms.createCustomSet);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      const setId = await createSet({ name, description, caseIds });
      toast.success("Set created");
      onClose();
      onCreated(setId);
    } catch (error) {
      logger.error("custom_set.create_failed", { error: String(error) });
      toast.error("Couldn't create the set. Please try again.");
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} size="md" mobile="sheet">
      <Modal.Header
        title="New set"
        description={
          caseIds.length > 0
            ? `Starts with the ${caseIds.length} selected algorithm${caseIds.length === 1 ? "" : "s"}.`
            : undefined
        }
      />
      <Modal.Body>
        <form id={formId} onSubmit={submit} className="space-y-4">
          <Field label="Name" required>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Back-slot F2L"
              maxLength={100}
              data-autofocus
            />
          </Field>
          <Field label="Description">
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Cases I still hesitate on"
              rows={2}
              maxLength={500}
            />
          </Field>
        </form>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="submit"
          form={formId}
          disabled={!name.trim()}
          loading={saving}
          loadingText="Creating…"
        >
          Create set
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

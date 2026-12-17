"use client";

import { useId, useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button, Field, Input, Modal, SwitchRow, Textarea, useToast } from "@/components/ui";
import { logger } from "@/lib/logger";

interface EditSetModalProps {
  set: {
    _id: Id<"customAlgorithmSets">;
    name: string;
    description: string | null;
    isPublic: boolean;
  };
  onClose: () => void;
}

/** Mount to open. */
export default function EditSetModal({ set, onClose }: EditSetModalProps) {
  const toast = useToast();
  const formId = useId();
  const updateSet = useMutation(api.algorithms.updateCustomSet);
  const [name, setName] = useState(set.name);
  const [description, setDescription] = useState(set.description ?? "");
  const [isPublic, setIsPublic] = useState(set.isPublic);
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      await updateSet({ setId: set._id, name, description, isPublic });
      toast.success("Set saved");
      onClose();
    } catch (error) {
      logger.error("custom_set.update_failed", { error: String(error) });
      toast.error("Couldn't save the set. Please try again.");
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} size="md" mobile="sheet">
      <Modal.Header title="Edit set" />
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
          <SwitchRow
            label="Public"
            description="Anyone with the link can view this set and save a copy. They never see your progress."
            checked={isPublic}
            onChange={setIsPublic}
          />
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
          loadingText="Saving…"
        >
          Save
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

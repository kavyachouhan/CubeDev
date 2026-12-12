"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Button, Modal, NumberStepper, SettingRow, useToast } from "@/components/ui";
import { LIMIT_BOUNDS, type TrainerLimits } from "@/lib/algorithms/queue";
import { logger } from "@/lib/logger";

interface LimitsDialogProps {
  open: boolean;
  onClose: () => void;
  limits: TrainerLimits;
}

/** Daily limits. Mount only while open, so it always starts from saved values. */
export default function LimitsDialog({ open, onClose, limits }: LimitsDialogProps) {
  const toast = useToast();
  const updateLimits = useMutation(api.trainer.updateLimits);
  const [draft, setDraft] = useState(limits);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await updateLimits(draft);
      toast.success("Daily limits saved");
      onClose();
    } catch (error) {
      logger.error("algorithm_trainer.limits_failed", { error: String(error) });
      toast.error("Couldn't save your limits. Please try again.");
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} size="md" mobile="sheet">
      <Modal.Header
        title="Daily limits"
        description="Small, regular sessions beat occasional long ones."
      />
      <Modal.Body className="space-y-3">
        <SettingRow
          label="New algorithms per day"
          description="Every new algorithm adds reviews over the following weeks."
          control={
            <NumberStepper
              aria-label="New algorithms per day"
              value={draft.newPerDay}
              onChange={(newPerDay) => setDraft({ ...draft, newPerDay })}
              {...LIMIT_BOUNDS.newPerDay}
            />
          }
        />
        <SettingRow
          label="Reviews per day"
          description="When more are due, the ones you're most likely to forget come first."
          control={
            <NumberStepper
              aria-label="Reviews per day"
              value={draft.reviewsPerDay}
              onChange={(reviewsPerDay) => setDraft({ ...draft, reviewsPerDay })}
              step={5}
              {...LIMIT_BOUNDS.reviewsPerDay}
            />
          }
        />
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={save} loading={saving} loadingText="Saving…">
          Save
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

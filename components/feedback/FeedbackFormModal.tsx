"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { useMutation } from "convex/react";
import { CircleCheck, MessageSquare } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { FeedbackForm } from "./FeedbackForm";
import type { Answers, PublicFeedbackForm } from "@/lib/feedback/types";

interface FeedbackFormModalProps {
  form: Pick<PublicFeedbackForm, "_id" | "title" | "description" | "fields" | "successMessage"> | null;
  open: boolean;
  onClose: () => void;
  onSubmitted?: (formId: string) => void;
}

function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  // Convex wraps server errors: "[CONVEX M(...)] [Request ID: …] Server Error\nUncaught Error: <msg>"
  const match = raw.match(/Uncaught Error:\s*(.+?)(?:\n|$)/);
  return match?.[1] ?? "Couldn't send your feedback. Please try again.";
}

/** Bottom sheet on mobile, dialog on desktop. */
export function FeedbackFormModal({ form, open, onClose, onSubmitted }: FeedbackFormModalProps) {
  const submit = useMutation(api.feedbackSubmissions.submit);
  const toast = useToast();
  const formDomId = useId().replace(/:/g, "");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ answered: number; total: number } | null>(null);
  const onProgress = useCallback((answered: number, total: number) => setProgress({ answered, total }), []);

  // Fresh state each time the sheet opens.
  useEffect(() => {
    if (open) {
      setDone(false);
      setSubmitError(null);
    }
  }, [open, form?._id]);

  if (!form) return null;

  const handleSubmit = async (answers: Answers) => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      await submit({
        formId: form._id as Id<"feedbackForms">,
        answers,
        route: window.location.pathname,
        userAgent: navigator.userAgent,
      });
      setDone(true);
      onSubmitted?.(form._id);
    } catch (error) {
      const message = errorMessage(error);
      setSubmitError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  if (done) {
    return (
      <Modal open={open} onClose={onClose} size="sm" mobile="sheet">
        <Modal.Header title="Thank you!" icon={<CircleCheck />} />
        <Modal.Body>
          <p className="type-body text-(--text-secondary)">{form.successMessage}</p>
        </Modal.Body>
        <Modal.Footer>
          <Button onClick={onClose} data-autofocus>
            Done
          </Button>
        </Modal.Footer>
      </Modal>
    );
  }

  return (
    <Modal open={open} onClose={onClose} size="lg" mobile="sheet" closeOnBackdrop={false}>
      <Modal.Header
        title={form.title}
        icon={<MessageSquare />}
        description={progress && progress.total > 1 ? `${progress.answered} of ${progress.total} answered` : undefined}
      />
      <Modal.Body>
        <FeedbackForm
          key={`${form._id}-${open}`}
          id={formDomId}
          fields={form.fields}
          description={form.description}
          onSubmit={handleSubmit}
          submitError={submitError}
          onProgress={onProgress}
        />
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose} disabled={submitting}>
          Cancel
        </Button>
        <Button type="submit" form={formDomId} loading={submitting} loadingText="Sending…">
          Send feedback
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

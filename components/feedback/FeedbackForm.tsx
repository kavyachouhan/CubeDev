"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/Alert";
import { FeedbackFieldRenderer, fieldDomId } from "./FeedbackFieldRenderer";
import { validateAnswer, validateAnswers, type ValidationErrors } from "@/lib/feedback/validation";
import type { AnswerValue, Answers, FeedbackField } from "@/lib/feedback/types";

interface FeedbackFormProps {
  /** DOM id of the <form>; a footer submit button links to it with form={id}. */
  id: string;
  fields: FeedbackField[];
  description?: string;
  onSubmit?: (answers: Answers) => void | Promise<void>;
  /** Server-side error to show above the fields. */
  submitError?: string | null;
  /** Reports how many questions have an answer (for a progress caption). */
  onProgress?: (answered: number, total: number) => void;
}

/**
 * Renders any configured form. Validation uses the same rules as the server
 * (lib/feedback/validation.ts), so errors show inline before a round trip.
 */
export function FeedbackForm({ id, fields, description, onSubmit, submitError, onProgress }: FeedbackFormProps) {
  const [answers, setAnswers] = useState<Answers>({});
  const [errors, setErrors] = useState<ValidationErrors>({});

  useEffect(() => {
    onProgress?.(fields.filter((f) => answers[f.id] !== undefined).length, fields.length);
  }, [answers, fields, onProgress]);

  const setAnswer = (field: FeedbackField, value: AnswerValue | undefined) => {
    setAnswers((prev) => {
      const next = { ...prev };
      if (value === undefined) delete next[field.id];
      else next[field.id] = value;
      return next;
    });
    // Clear a field's error as soon as it becomes valid.
    if (errors[field.id] && !validateAnswer(field, value)) {
      setErrors(({ [field.id]: _cleared, ...rest }) => rest);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const found = validateAnswers(fields, answers);
    setErrors(found);
    const firstInvalid = fields.find((f) => found[f.id]);
    if (firstInvalid) {
      const el = document.getElementById(fieldDomId(id, firstInvalid.id));
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      (el?.matches("input, textarea, select") ? el : el?.querySelector<HTMLElement>("input, button, textarea, select"))?.focus({ preventScroll: true });
      return;
    }
    if (found._form) return;
    await onSubmit?.(answers);
  };

  return (
    <form id={id} onSubmit={handleSubmit} noValidate className="space-y-6">
      {description && <p className="type-body text-(--text-secondary)">{description}</p>}
      {(submitError || errors._form) && <Alert tone="error">{submitError || errors._form}</Alert>}
      {fields.map((field) => (
        <FeedbackFieldRenderer
          key={field.id}
          idPrefix={id}
          field={field}
          value={answers[field.id]}
          onChange={(value) => setAnswer(field, value)}
          error={errors[field.id]}
        />
      ))}
    </form>
  );
}

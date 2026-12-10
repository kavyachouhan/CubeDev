"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import {
  AlignLeft,
  CheckSquare,
  ChevronDownSquare,
  CircleDot,
  Gauge,
  Plus,
  Star,
  ToggleLeft,
  Type,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { IconButton } from "@/components/ui/IconButton";
import { SelectMenu } from "@/components/ui/Menu";
import { Modal } from "@/components/ui/Modal";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { SwitchRow } from "@/components/ui/Switch";
import { validateFormConfig, type ValidationErrors } from "@/lib/feedback/validation";
import {
  CHOICE_TYPES,
  DEFAULT_DISPLAY,
  DEFAULT_TARGETING,
  DEFAULT_TEXT_MAX,
  FIELD_TYPES,
  FIELD_TYPE_LABELS,
  SHORT_TEXT_MAX,
  TEXT_TYPES,
  type FeedbackField,
  type FieldOption,
  type FieldType,
} from "@/lib/feedback/types";

export const FIELD_TYPE_META: Record<FieldType, { icon: React.ReactNode; description: string }> = {
  short_text: { icon: <Type />, description: "One line, up to 200 characters" },
  long_text: { icon: <AlignLeft />, description: "Paragraph answer" },
  select: { icon: <ChevronDownSquare />, description: "Pick one from a dropdown" },
  radio: { icon: <CircleDot />, description: "Pick one, all options visible" },
  checkbox: { icon: <CheckSquare />, description: "Pick any number of options" },
  boolean: { icon: <ToggleLeft />, description: "Yes or no" },
  rating: { icon: <Star />, description: "3 to 10 stars" },
  scale: { icon: <Gauge />, description: "Numbers, e.g. 0–10 for NPS" },
};

function slugifyValue(label: string) {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/** Sensible defaults when an admin switches a question's type. */
export function retypeField(field: FeedbackField, type: FieldType): FeedbackField {
  const next: FeedbackField = { id: field.id, type, label: field.label, required: field.required, helpText: field.helpText };
  if (CHOICE_TYPES.includes(type)) {
    next.options = field.options?.length
      ? field.options
      : [
          { value: "option-1", label: "Option 1" },
          { value: "option-2", label: "Option 2" },
        ];
    if (type === "select") next.placeholder = field.placeholder;
  }
  if (TEXT_TYPES.includes(type)) next.placeholder = field.placeholder;
  if (type === "rating") next.max = 5;
  if (type === "scale") {
    next.min = 0;
    next.max = 10;
  }
  return next;
}

/** Errors for one question, checked with the same rules as the whole form. */
function validateQuestion(field: FeedbackField, others: FeedbackField[]): ValidationErrors {
  const all = validateFormConfig({
    slug: "x",
    name: "x",
    title: "x",
    successMessage: "x",
    status: "draft",
    priority: 0,
    fields: [...others, field],
    targeting: DEFAULT_TARGETING,
    schedule: {},
    display: DEFAULT_DISPLAY,
  });
  const prefix = `fields.${others.length}.`;
  return Object.fromEntries(
    Object.entries(all)
      .filter(([k]) => k.startsWith(prefix))
      .map(([k, v]) => [k.slice(prefix.length), v]),
  );
}

function OptionsEditor({
  options,
  onChange,
  error,
}: {
  options: FieldOption[];
  onChange: (options: FieldOption[]) => void;
  error?: string;
}) {
  const update = (i: number, patch: Partial<FieldOption>) => onChange(options.map((o, j) => (j === i ? { ...o, ...patch } : o)));

  return (
    <fieldset className="space-y-2">
      <legend className="type-label mb-1">Options</legend>
      <p className="type-caption">The stored value is used in exports. It follows the label until you edit it.</p>
      <ol className="space-y-2">
        {options.map((option, i) => (
          <li key={i} className="flex items-start gap-2">
            <span className="type-caption w-5 pt-2.5 text-right shrink-0">{i + 1}.</span>
            <div className="grid flex-1 gap-2 sm:grid-cols-2 min-w-0">
              <Input
                aria-label={`Option ${i + 1} label`}
                placeholder="Label"
                value={option.label}
                onChange={(e) => {
                  const label = e.target.value;
                  const autoValue = option.value === "" || option.value === slugifyValue(option.label);
                  update(i, autoValue ? { label, value: slugifyValue(label) } : { label });
                }}
              />
              <Input
                aria-label={`Option ${i + 1} stored value`}
                placeholder="stored-value"
                value={option.value}
                className="font-mono"
                onChange={(e) => update(i, { value: e.target.value })}
              />
            </div>
            <IconButton
              aria-label={`Remove option ${i + 1}`}
              icon={<X />}
              disabled={options.length <= 2}
              onClick={() => onChange(options.filter((_, j) => j !== i))}
            />
          </li>
        ))}
      </ol>
      {error && (
        <p role="alert" className="text-xs text-(--error) font-inter">
          {error}
        </p>
      )}
      <Button
        size="sm"
        variant="secondary"
        iconLeft={<Plus />}
        onClick={() => onChange([...options, { value: `option-${options.length + 1}`, label: `Option ${options.length + 1}` }])}
      >
        Add option
      </Button>
    </fieldset>
  );
}

interface QuestionModalProps {
  /** The question being edited, or a blank one for "Add question". Null closes the modal. */
  field: FeedbackField | null;
  isNew: boolean;
  /** Every other question in the form (for unique keys). */
  others: FeedbackField[];
  hasResponses: boolean;
  onClose: () => void;
  onSave: (field: FeedbackField) => void;
}

export function QuestionModal({ field, isNew, others, hasResponses, onClose, onSave }: QuestionModalProps) {
  const formId = useId().replace(/:/g, "");
  const [draft, setDraft] = useState<FeedbackField | null>(field);
  const [errors, setErrors] = useState<ValidationErrors>({});

  useEffect(() => {
    setDraft(field);
    setErrors({});
  }, [field]);

  if (!draft) return null;

  const set = (patch: Partial<FeedbackField>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const isText = TEXT_TYPES.includes(draft.type);
  const textCap = draft.type === "short_text" ? SHORT_TEXT_MAX : DEFAULT_TEXT_MAX;
  const optionError = errors.options ?? Object.entries(errors).find(([k]) => k.startsWith("options."))?.[1];

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = validateQuestion(draft, others);
    setErrors(found);
    if (Object.keys(found).length === 0) onSave(draft);
  };

  return (
    <Modal open={!!field} onClose={onClose} size="lg" mobile="fullscreen" closeOnBackdrop={false}>
      <Modal.Header title={isNew ? "Add question" : "Edit question"} />
      <Modal.Body>
        <form id={formId} onSubmit={submit} noValidate className="space-y-5">
          <Field label="Question" required error={errors.label}>
            <Input value={draft.label} invalid={!!errors.label} onChange={(e) => set({ label: e.target.value })} data-autofocus />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <span className="type-label block mb-1.5">Answer type</span>
              <SelectMenu<FieldType>
                label="Answer type"
                value={draft.type}
                onChange={(type) => setDraft(retypeField(draft, type))}
                options={FIELD_TYPES.map((t) => ({
                  value: t,
                  label: FIELD_TYPE_LABELS[t],
                  textLabel: FIELD_TYPE_LABELS[t],
                  icon: FIELD_TYPE_META[t].icon,
                  description: FIELD_TYPE_META[t].description,
                }))}
              />
            </div>
            <Field
              label="Answer key"
              error={errors.id}
              hint={hasResponses ? "Changing it detaches answers already collected." : "Used in exports and analytics."}
            >
              <Input
                value={draft.id}
                className="font-mono"
                invalid={!!errors.id}
                onChange={(e) => set({ id: e.target.value.replace(/[^A-Za-z0-9_]/g, "") })}
              />
            </Field>
          </div>

          <Field label="Help text" error={errors.helpText} hint="Shown under the question.">
            <Input value={draft.helpText ?? ""} onChange={(e) => set({ helpText: e.target.value || undefined })} />
          </Field>

          {(isText || draft.type === "select") && (
            <Field label="Placeholder" error={errors.placeholder}>
              <Input value={draft.placeholder ?? ""} onChange={(e) => set({ placeholder: e.target.value || undefined })} />
            </Field>
          )}

          {isText && (
            <div>
              <span className="type-label block mb-1.5">Maximum length</span>
              <NumberStepper
                aria-label="Maximum characters"
                min={1}
                max={textCap}
                step={draft.type === "short_text" ? 10 : 50}
                value={draft.maxLength ?? textCap}
                onChange={(maxLength) => set({ maxLength })}
                suffix="characters"
              />
            </div>
          )}

          {draft.type === "rating" && (
            <div>
              <span className="type-label block mb-1.5">Number of stars</span>
              <NumberStepper aria-label="Number of stars" min={3} max={10} value={draft.max ?? 5} onChange={(max) => set({ max })} suffix="stars" />
              {errors.max && <p className="text-xs text-(--error) font-inter mt-1.5">{errors.max}</p>}
            </div>
          )}

          {draft.type === "scale" && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <span className="type-label block mb-1.5">From</span>
                  <NumberStepper aria-label="Scale start" min={0} max={9} value={draft.min ?? 0} onChange={(min) => set({ min })} />
                </div>
                <div>
                  <span className="type-label block mb-1.5">To</span>
                  <NumberStepper aria-label="Scale end" min={1} max={20} value={draft.max ?? 10} onChange={(max) => set({ max })} />
                </div>
              </div>
              {errors.max && <p className="text-xs text-(--error) font-inter">{errors.max}</p>}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Low-end label">
                  <Input value={draft.minLabel ?? ""} placeholder="Not likely" onChange={(e) => set({ minLabel: e.target.value || undefined })} />
                </Field>
                <Field label="High-end label">
                  <Input value={draft.maxLabel ?? ""} placeholder="Very likely" onChange={(e) => set({ maxLabel: e.target.value || undefined })} />
                </Field>
              </div>
            </div>
          )}

          {CHOICE_TYPES.includes(draft.type) && (
            <OptionsEditor options={draft.options ?? []} onChange={(options) => set({ options })} error={optionError} />
          )}

          <SwitchRow
            label="Required"
            description="People must answer this question to send the form."
            checked={draft.required}
            onChange={(required) => set({ required })}
          />
        </form>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" form={formId}>
          {isNew ? "Add question" : "Save question"}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

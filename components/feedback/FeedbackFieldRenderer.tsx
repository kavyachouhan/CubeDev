"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { Star } from "lucide-react";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/Field";
import { SelectMenu } from "@/components/ui/Menu";
import { OptionTiles } from "@/components/ui/OptionTiles";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { cx } from "@/lib/cx";
import { numericBounds, textLimit } from "@/lib/feedback/validation";
import type { AnswerValue, FeedbackField } from "@/lib/feedback/types";

/*
 * Renders one configured field with design-system controls. Every field type
 * in lib/feedback/types.ts must have a branch here.
 */

interface FieldRendererProps {
  field: FeedbackField;
  value: AnswerValue | undefined;
  onChange: (value: AnswerValue | undefined) => void;
  error?: string;
  /** DOM id prefix so labels/errors stay unique when a form renders twice (admin preview). */
  idPrefix: string;
}

/** Scales with at most this many steps use a SegmentedControl. */
const SEGMENTED_SCALE_MAX = 6;

export function fieldDomId(idPrefix: string, fieldId: string) {
  return `${idPrefix}-${fieldId}`;
}

function RequiredMark({ required }: { required: boolean }) {
  return required ? (
    <span className="text-(--error) ml-0.5" aria-hidden>
      *
    </span>
  ) : null;
}

/** fieldset + legend + hint/error, shared by every grouped control. */
function Group({
  id,
  field,
  error,
  children,
  legend = true,
}: {
  id: string;
  field: FeedbackField;
  error?: string;
  children: ReactNode;
  /** OptionTiles renders its own legend. */
  legend?: boolean;
}) {
  return (
    <fieldset
      id={id}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? `${id}-error` : field.helpText ? `${id}-hint` : undefined}
      className="min-w-0"
    >
      {legend && (
        <legend id={`${id}-legend`} className="type-label mb-2">
          {field.label}
          <RequiredMark required={field.required} />
        </legend>
      )}
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-(--error) font-inter mt-1.5">
          {error}
        </p>
      ) : (
        field.helpText && (
          <p id={`${id}-hint`} className="type-caption mt-1.5">
            {field.helpText}
          </p>
        )
      )}
    </fieldset>
  );
}

/** Star rating: a radio group of 44px targets. */
function StarRating({
  labelledBy,
  max,
  value,
  onChange,
}: {
  labelledBy: string;
  max: number;
  value: number | undefined;
  onChange: (value: number) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const values = Array.from({ length: max }, (_, i) => i + 1);

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = Math.min(max - 1, Math.max(0, index + step));
    onChange(values[next]);
    refs.current[next]?.focus();
  };

  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="flex flex-wrap gap-0.5">
      {values.map((n, index) => {
        const filled = value !== undefined && n <= value;
        return (
          <button
            key={n}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={n === value}
            aria-label={`${n} of ${max} stars`}
            tabIndex={n === value || (value === undefined && index === 0) ? 0 : -1}
            onClick={() => onChange(n)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-(--radius-control) text-(--text-muted) hover:text-(--warning) hover:bg-(--surface-elevated) transition-colors"
          >
            <Star aria-hidden className={cx("w-7 h-7", filled && "fill-(--warning) text-(--warning)")} />
          </button>
        );
      })}
    </div>
  );
}

/** 7–11 step scales (e.g. NPS): a wrapping grid styled like a segmented control. */
function ScaleGrid({
  labelledBy,
  values,
  value,
  onChange,
}: {
  labelledBy: string;
  values: number[];
  value: number | undefined;
  onChange: (value: number) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + values.length) % values.length;
    onChange(values[next]);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      className="grid grid-cols-6 sm:grid-cols-11 gap-1 p-1 rounded-(--radius-control) bg-(--surface-elevated) border border-(--border)"
    >
      {values.map((n, index) => {
        const selected = n === value;
        return (
          <button
            key={n}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected || (value === undefined && index === 0) ? 0 : -1}
            onClick={() => onChange(n)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className={cx(
              "min-h-10 rounded-(--radius-control) text-sm font-mono font-medium transition-colors",
              selected ? "bg-(--primary) text-(--on-primary)" : "text-(--text-secondary) hover:text-(--text-primary) hover:bg-(--surface)",
            )}
          >
            {n}
          </button>
        );
      })}
    </div>
  );
}

export function FeedbackFieldRenderer({ field, value, onChange, error, idPrefix }: FieldRendererProps) {
  const id = fieldDomId(idPrefix, field.id);

  switch (field.type) {
    case "short_text":
    case "long_text": {
      const limit = textLimit(field);
      const text = typeof value === "string" ? value : "";
      const common = {
        id,
        value: text,
        maxLength: limit,
        placeholder: field.placeholder,
        invalid: !!error,
        onChange: (e: { target: { value: string } }) => onChange(e.target.value),
      };
      return (
        <Field
          label={field.label}
          required={field.required}
          hint={field.helpText}
          error={error}
          aside={text.length > limit * 0.8 ? `${text.length}/${limit}` : undefined}
        >
          {field.type === "short_text" ? <Input {...common} /> : <Textarea rows={4} {...common} />}
        </Field>
      );
    }

    case "select":
      return (
        <Field label={field.label} required={field.required} hint={field.helpText} error={error}>
          <SelectMenu
            id={id}
            label={field.label}
            placeholder={field.placeholder || "Select an option…"}
            value={typeof value === "string" ? value : null}
            onChange={(next) => onChange(next)}
            searchable={(field.options?.length ?? 0) > 8}
            options={(field.options ?? []).map((o) => ({ value: o.value, label: o.label }))}
          />
        </Field>
      );

    case "radio":
      return (
        <Group id={id} field={field} error={error} legend={false}>
          <OptionTiles
            dense
            legend={
              <>
                {field.label}
                <RequiredMark required={field.required} />
              </>
            }
            columns="grid-cols-1 sm:grid-cols-2"
            value={typeof value === "string" ? value : ""}
            onChange={(next) => onChange(next)}
            options={(field.options ?? []).map((o) => ({ value: o.value, label: o.label }))}
          />
        </Group>
      );

    case "checkbox": {
      const selected = Array.isArray(value) ? value : [];
      return (
        <Group id={id} field={field} error={error}>
          <div className="grid gap-1 sm:grid-cols-2">
            {(field.options ?? []).map((o) => (
              <Checkbox
                key={o.value}
                label={o.label}
                className="min-h-11 items-center px-1"
                checked={selected.includes(o.value)}
                onChange={(e) => {
                  const next = e.target.checked ? [...selected, o.value] : selected.filter((v) => v !== o.value);
                  onChange(next.length ? next : undefined);
                }}
              />
            ))}
          </div>
        </Group>
      );
    }

    case "boolean":
      return (
        <Group id={id} field={field} error={error}>
          <SegmentedControl
            aria-label={field.label}
            fullWidth
            size="lg"
            value={value === true ? "yes" : value === false ? "no" : ""}
            onChange={(next) => onChange(next === "yes")}
            options={[
              { value: "yes", label: "Yes" },
              { value: "no", label: "No" },
            ]}
          />
        </Group>
      );

    case "rating":
    case "scale": {
      const { min, max } = numericBounds(field);
      const values = Array.from({ length: max - min + 1 }, (_, i) => min + i);
      const current = typeof value === "number" ? value : undefined;
      return (
        <Group id={id} field={field} error={error}>
          {field.type === "rating" ? (
            <StarRating labelledBy={`${id}-legend`} max={max} value={current} onChange={onChange} />
          ) : values.length <= SEGMENTED_SCALE_MAX ? (
            <SegmentedControl
              aria-label={field.label}
              fullWidth
              size="lg"
              value={current === undefined ? "" : String(current)}
              onChange={(next) => onChange(Number(next))}
              options={values.map((n) => ({ value: String(n), label: n }))}
            />
          ) : (
            <ScaleGrid labelledBy={`${id}-legend`} values={values} value={current} onChange={onChange} />
          )}
          {field.type === "scale" && (field.minLabel || field.maxLabel) && (
            <div className="flex justify-between gap-4 type-caption mt-1.5">
              <span>{field.minLabel}</span>
              <span className="text-right">{field.maxLabel}</span>
            </div>
          )}
        </Group>
      );
    }
  }
}

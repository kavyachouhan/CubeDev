"use client";

import { ArrowDown, ArrowUp, MoreVertical, Pencil, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { IconButton } from "@/components/ui/IconButton";
import { Menu } from "@/components/ui/Menu";
import { cx } from "@/lib/cx";
import { FIELD_TYPE_LABELS, type FeedbackField } from "@/lib/feedback/types";
import type { ValidationErrors } from "@/lib/feedback/validation";
import { FIELD_TYPE_META } from "./QuestionModal";

interface QuestionListProps {
  fields: FeedbackField[];
  errors: ValidationErrors;
  onEdit: (index: number) => void;
  onMove: (index: number, direction: -1 | 1) => void;
  onRemove: (index: number) => void;
}

/** Compact, reorderable list of questions; editing happens in QuestionModal. */
export function QuestionList({ fields, errors, onEdit, onMove, onRemove }: QuestionListProps) {
  return (
    <ol className="space-y-2">
      {fields.map((field, index) => {
        const hasError = Object.keys(errors).some((k) => k.startsWith(`fields.${index}.`));
        return (
          <li
            key={`${field.id}-${index}`}
            className={cx(
              "flex items-center gap-2 sm:gap-3 bg-(--surface-elevated) rounded-(--radius-control) border p-2 pl-3",
              hasError ? "border-(--error)" : "border-(--border)",
            )}
          >
            <span className="type-caption w-5 shrink-0 text-right font-mono">{index + 1}</span>
            <span className="hidden sm:inline-flex shrink-0 text-(--primary) [&_svg]:w-4 [&_svg]:h-4" aria-hidden>
              {FIELD_TYPE_META[field.type].icon}
            </span>
            <button
              type="button"
              onClick={() => onEdit(index)}
              className="min-w-0 flex-1 text-left py-1.5 group"
            >
              <span className="block text-sm font-medium text-(--text-primary) font-inter truncate group-hover:text-(--primary) transition-colors">
                {field.label || <span className="text-(--text-muted)">Untitled question</span>}
              </span>
              <span className="flex flex-wrap items-center gap-1.5 mt-0.5">
                <Badge size="sm">{FIELD_TYPE_LABELS[field.type]}</Badge>
                {field.required && <span className="type-caption">Required</span>}
                {hasError && <span className="text-xs text-(--error) font-inter">Needs attention</span>}
              </span>
            </button>

            {/* Desktop: inline actions */}
            <div className="hidden sm:flex items-center shrink-0">
              <IconButton size="sm" aria-label={`Move question ${index + 1} up`} icon={<ArrowUp />} disabled={index === 0} onClick={() => onMove(index, -1)} />
              <IconButton
                size="sm"
                aria-label={`Move question ${index + 1} down`}
                icon={<ArrowDown />}
                disabled={index === fields.length - 1}
                onClick={() => onMove(index, 1)}
              />
              <IconButton size="sm" aria-label={`Edit question ${index + 1}`} icon={<Pencil />} onClick={() => onEdit(index)} />
              <IconButton size="sm" aria-label={`Remove question ${index + 1}`} icon={<Trash2 />} onClick={() => onRemove(index)} />
            </div>

            {/* Mobile: one menu */}
            <div className="sm:hidden shrink-0">
              <Menu
                title={field.label || `Question ${index + 1}`}
                items={[
                  { label: "Edit", icon: <Pencil />, onSelect: () => onEdit(index) },
                  { label: "Move up", icon: <ArrowUp />, disabled: index === 0, onSelect: () => onMove(index, -1) },
                  { label: "Move down", icon: <ArrowDown />, disabled: index === fields.length - 1, onSelect: () => onMove(index, 1) },
                  { type: "separator" },
                  { label: "Remove", icon: <Trash2 />, tone: "danger", onSelect: () => onRemove(index) },
                ]}
                trigger={(props) => <IconButton {...props} aria-label={`Actions for question ${index + 1}`} icon={<MoreVertical />} />}
              />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

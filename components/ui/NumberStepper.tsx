"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Minus, Plus } from "lucide-react";
import { cx } from "@/lib/cx";
import { Input } from "./Field";
import { IconButton } from "./IconButton";

export interface NumberStepperProps {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  size?: "sm" | "md";
  "aria-label": string;
  /** Unit or context shown after the field, e.g. "cubes" or "/ 4". */
  suffix?: ReactNode;
  disabled?: boolean;
  className?: string;
}

const clamp = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.floor(n)));

/**
 * A whole number with − / + buttons and a typeable field between them.
 *
 * Use instead of `<Input type="number">`: the native spinner is tiny, unstyled
 * and inconsistent across browsers. The field keeps a draft while typing and
 * commits (clamped) on blur or Enter; Escape reverts. Arrow keys step,
 * PageUp/PageDown step by ten, Home/End jump to the limits.
 */
export function NumberStepper({
  value,
  onChange,
  min,
  max,
  step = 1,
  size = "md",
  "aria-label": ariaLabel,
  suffix,
  disabled = false,
  className,
}: NumberStepperProps) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);

  const commit = (next: number) => {
    const clamped = Number.isFinite(next) ? clamp(next, min, max) : value;
    setDraft(String(clamped));
    if (clamped !== value) onChange(clamped);
  };

  const keys: Record<string, number> = {
    ArrowUp: value + step,
    ArrowDown: value - step,
    PageUp: value + step * 10,
    PageDown: value - step * 10,
    Home: min,
    End: max,
  };

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cx(
        "inline-flex items-center gap-0.5 p-0.5 rounded-(--radius-control) border border-(--border) bg-(--surface-elevated)",
        "transition-colors duration-(--duration-fast) focus-within:border-(--primary)",
        disabled && "opacity-50",
        className,
      )}
    >
      <IconButton
        size={size === "sm" ? "sm" : "md"}
        aria-label={`Decrease ${ariaLabel.toLowerCase()}`}
        icon={<Minus />}
        disabled={disabled || value <= min}
        onClick={() => commit(value - step)}
      />
      <Input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        role="spinbutton"
        aria-label={ariaLabel}
        aria-valuenow={value}
        aria-valuemin={min}
        aria-valuemax={max}
        size={size}
        disabled={disabled}
        value={draft}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
        onBlur={() => commit(draft === "" ? value : Number(draft))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            commit(draft === "" ? value : Number(draft));
          } else if (e.key === "Escape") {
            setDraft(String(value));
          } else if (e.key in keys) {
            e.preventDefault();
            commit(keys[e.key]);
          }
        }}
        // The group is the control, so the field matches the buttons' height
        // instead of growing to 44px on touch screens; the buttons keep their
        // 44px hit areas through IconButton.
        className={cx(
          "type-time text-center tabular-nums px-1! py-0! min-h-0! border-transparent! bg-transparent! shadow-none!",
          size === "sm" ? "w-10 h-7" : "w-14 h-9",
        )}
      />
      {suffix !== undefined && (
        <span className="-ml-1 pr-1 text-sm text-(--text-secondary) whitespace-nowrap select-none">
          {suffix}
        </span>
      )}
      <IconButton
        size={size === "sm" ? "sm" : "md"}
        aria-label={`Increase ${ariaLabel.toLowerCase()}`}
        icon={<Plus />}
        disabled={disabled || value >= max}
        onClick={() => commit(value + step)}
      />
    </div>
  );
}

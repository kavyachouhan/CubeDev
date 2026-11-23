"use client";

import type { ReactNode } from "react";
import { SegmentedControl, SelectMenu } from "@/components/ui";

export interface ToolFilterOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

interface ToolFilterProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: ToolFilterOption<T>[];
  /** Accessible name, and the sheet title on phones. */
  label: string;
}

/**
 * A short choice (scope, result type, format). Below `sm` it is a select that
 * opens the shared bottom sheet, so long labels like country names never
 * squeeze; from `sm` it is a segmented control like the other CubeDev
 * filters. Same pattern as components/algorithm/SessionTypeFilter.tsx.
 */
export function ToolFilter<T extends string>({ value, onChange, options, label }: ToolFilterProps<T>) {
  return (
    <>
      <div className="sm:hidden">
        <SelectMenu
          label={label}
          value={value}
          onChange={onChange}
          options={options.map((o) => ({ value: o.value, label: o.label, textLabel: o.label, icon: o.icon }))}
        />
      </div>
      <div className="hidden sm:block">
        <SegmentedControl
          aria-label={label}
          size="sm"
          value={value}
          onChange={onChange}
          options={options.map((o) => ({ value: o.value, label: o.label }))}
        />
      </div>
    </>
  );
}

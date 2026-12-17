"use client";

import { MoreHorizontal, Play, X } from "lucide-react";
import { Button, ButtonLink, IconButton, Menu, type MenuItem } from "@/components/ui";

export interface SelectionAction {
  label: string;
  icon: React.ReactNode;
  onSelect: () => void;
  disabled?: boolean;
}

interface SelectionBarProps {
  count: number;
  /** Omit when the selection is too large to practise at once. */
  practiceHref?: string;
  practiceLimit: number;
  actions: SelectionAction[];
  onClear: () => void;
}

/**
 * What to do with the selected cases. Floats above the bottom edge while
 * anything is selected: one row on phones, with the rest behind More.
 */
export default function SelectionBar({
  count,
  practiceHref,
  practiceLimit,
  actions,
  onClear,
}: SelectionBarProps) {
  const menuItems: MenuItem[] = actions;
  return (
    <div
      role="region"
      aria-label="Selected cases"
      className="sticky bottom-3 sm:bottom-4 z-(--z-sticky) mx-auto w-full lg:w-fit flex items-center gap-2 p-2 rounded-(--radius-panel) bg-(--surface) border border-(--primary) shadow-(--shadow-popover)"
    >
      <IconButton size="sm" aria-label="Clear selection" onClick={onClear} icon={<X />} />
      <span className="type-label whitespace-nowrap mr-auto lg:mr-4" aria-live="polite">
        {count} selected
      </span>

      <div className="hidden lg:flex items-center gap-2">
        {actions.map((action) => (
          <Button
            key={action.label}
            size="sm"
            variant="ghost"
            onClick={action.onSelect}
            disabled={action.disabled}
            iconLeft={<span className="contents [&_svg]:w-4 [&_svg]:h-4">{action.icon}</span>}
          >
            {action.label}
          </Button>
        ))}
      </div>
      <div className="lg:hidden">
        <Menu
          title={`${count} selected`}
          placement="top-end"
          items={menuItems}
          trigger={(props) => (
            <IconButton {...props} size="sm" aria-label="More actions" icon={<MoreHorizontal />} />
          )}
        />
      </div>

      {practiceHref ? (
        <ButtonLink
          size="sm"
          href={practiceHref}
          iconLeft={<Play aria-hidden className="w-4 h-4" />}
        >
          Practise
        </ButtonLink>
      ) : (
        <Button size="sm" disabled>
          Practise (max {practiceLimit})
        </Button>
      )}
    </div>
  );
}

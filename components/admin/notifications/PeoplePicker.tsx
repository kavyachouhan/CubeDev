"use client";

import { useEffect, useState } from "react";
import { useQuery } from "convex/react";
import { Check, Plus, X } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Field, SearchInput } from "@/components/ui/Field";
import { IconButton } from "@/components/ui/IconButton";
import { MAX_PEOPLE } from "@/lib/notifications/types";
import type { Person } from "./shared";

const SEARCH_DELAY_MS = 300;
const MAX_RESULTS = 8;

interface PeoplePickerProps {
  selected: Person[];
  onChange: (people: Person[]) => void;
  error?: string;
}

/** Finds accounts by name or ID and collects as many as needed. */
export function PeoplePicker({ selected, onChange, error }: PeoplePickerProps) {
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(text.trim()), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [text]);

  const results = useQuery(
    api.admin.getAllUsersAdmin,
    search ? { searchQuery: search, limit: MAX_RESULTS } : "skip",
  );
  const chosen = new Set(selected.map((person) => person.id));
  const full = selected.length >= MAX_PEOPLE;

  const toggle = (person: Person) =>
    onChange(
      chosen.has(person.id)
        ? selected.filter(({ id }) => id !== person.id)
        : [...selected, person],
    );

  return (
    <div className="space-y-3">
      <Field
        label="People"
        error={error}
        hint={selected.length > 0 ? `${selected.length} selected` : undefined}
      >
        <SearchInput
          value={text}
          onChange={setText}
          placeholder="Search by name or WCA ID"
          invalid={!!error}
        />
      </Field>

      {search && (
        <div aria-live="polite">
          {results === undefined ? (
            <p className="type-caption">Searching…</p>
          ) : results.length === 0 ? (
            <p className="type-caption">No one found</p>
          ) : (
            <ul className="divide-y divide-(--border) overflow-hidden rounded-(--radius-panel) border border-(--border) bg-(--surface-elevated)">
              {results.map(({ _id, name, wcaId }) => {
                const isChosen = chosen.has(_id);
                return (
                  <li key={_id}>
                    <button
                      type="button"
                      aria-pressed={isChosen}
                      disabled={full && !isChosen}
                      onClick={() => toggle({ id: _id, name, wcaId })}
                      className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-(--surface) transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="type-label block truncate">{name}</span>
                        <span className="type-caption">{wcaId}</span>
                      </span>
                      {isChosen ? (
                        <Check aria-hidden className="w-4 h-4 shrink-0 text-(--primary)" />
                      ) : (
                        <Plus aria-hidden className="w-4 h-4 shrink-0 text-(--text-muted)" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {selected.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Selected people">
          {selected.map((person) => (
            <li
              key={person.id}
              className="inline-flex max-w-full items-center gap-1 rounded-(--radius-badge) border border-(--border) bg-(--surface-elevated) pl-2.5 pr-0.5"
            >
              <span className="type-caption truncate text-(--text-secondary)!">{person.name}</span>
              <IconButton
                size="sm"
                aria-label={`Remove ${person.name}`}
                icon={<X />}
                onClick={() => toggle(person)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

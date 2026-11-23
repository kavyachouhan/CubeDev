"use client";

import { useEffect, useId, useState } from "react";
import type { FormEvent } from "react";
import { AlertCircle, Search } from "lucide-react";
import { Button, Input } from "@/components/ui";
import { isWcaIdentifier, normalizeIdentifier } from "@/lib/identifier-utils";

interface WcaIdFormProps {
  /** The ID currently in the URL. */
  value: string | null;
  onSubmit: (wcaId: string) => void;
  loading?: boolean;
  submitLabel?: string;
}

export const INVALID_WCA_ID =
  "A WCA ID is 4 digits, 4 letters and 2 digits, e.g. 2009ZEMD01.";

/** WCA ID input with its submit button (full width below it on phones). */
export function WcaIdForm({ value, onSubmit, loading, submitLabel = "Look up" }: WcaIdFormProps) {
  const [draft, setDraft] = useState(value ?? "");
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();

  useEffect(() => setDraft(value ?? ""), [value]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!isWcaIdentifier(draft)) {
      setError(INVALID_WCA_ID);
      return;
    }
    const normalized = normalizeIdentifier(draft);
    setError(null);
    setDraft(normalized);
    onSubmit(normalized);
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-1.5">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value.toUpperCase());
            if (error) setError(null);
          }}
          placeholder="WCA ID, e.g. 2009ZEMD01"
          aria-label="WCA ID"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          leading={<Search className="w-4 h-4" aria-hidden />}
          maxLength={10}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="flex-1 min-w-0 font-mono"
        />
        {/* Full width below the input on phones; inline from sm. */}
        <Button type="submit" loading={loading} className="w-full shrink-0 sm:w-auto">
          {submitLabel}
        </Button>
      </div>
      {error && (
        <p id={errorId} role="alert" className="flex items-start gap-1.5 text-xs text-(--error) font-inter">
          <AlertCircle className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden />
          {error}
        </p>
      )}
    </form>
  );
}

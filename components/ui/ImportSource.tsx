"use client";

import { useState } from "react";
import type { DragEvent } from "react";
import { ClipboardPaste, File as FileIcon, FolderOpen } from "lucide-react";
import { cx } from "@/lib/cx";
import { Alert } from "./Alert";
import { CardIcon } from "./Card";
import { Field, Textarea } from "./Field";
import { Tabs } from "./Tabs";

export interface ImportSourceProps {
  /** The raw text being imported, however it arrived. */
  value: string;
  /** `fileName` is set when the text came from a file. */
  onChange: (value: string, fileName?: string) => void;
  /** Accessible name for the text area and file picker, e.g. "Timer data". */
  label: string;
  placeholder: string;
  /** Extensions with the dot. */
  extensions: readonly string[];
  disabled?: boolean;
}

/**
 * The input half of every import dialog: paste text, or choose or drop a file.
 * A chosen file opens in the paste tab, so it can be checked and corrected.
 * The dialog owns validation and what happens next.
 */
export function ImportSource({
  value,
  onChange,
  label,
  placeholder,
  extensions,
  disabled,
}: ImportSourceProps) {
  const [tab, setTab] = useState<"paste" | "file">("paste");
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const readFile = async (file: File | undefined) => {
    if (!file || disabled) return;
    const allowed =
      extensions.some((extension) => file.name.toLowerCase().endsWith(extension)) ||
      file.type.startsWith("text/") ||
      file.type === "application/json";
    if (!allowed) {
      setError(`Choose a ${extensions.join(", ")} file.`);
      return;
    }
    try {
      const text = await file.text();
      if (!text.trim()) {
        setError("That file is empty.");
        return;
      }
      setError(null);
      onChange(text, file.name);
      setTab("paste");
    } catch {
      setError("That file couldn't be read. Try again, or paste its contents.");
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    void readFile(event.dataTransfer.files[0]);
  };

  return (
    <div className="space-y-4">
      <Tabs
        aria-label="Import method"
        value={tab}
        onChange={setTab}
        items={[
          { value: "paste", label: "Paste data", icon: <ClipboardPaste /> },
          { value: "file", label: "Upload file", icon: <FileIcon /> },
        ]}
      />

      {tab === "paste" ? (
        <Field label={label} hideLabel>
          <Textarea
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={placeholder}
            disabled={disabled}
            rows={8}
            className="type-time text-sm! resize-none"
          />
        </Field>
      ) : (
        <div
          className={cx(
            "relative border-2 border-dashed rounded-(--radius-panel) p-8 text-center transition-colors",
            dragging
              ? "border-(--primary) bg-(--primary)/5"
              : "border-(--border) hover:border-(--primary)/50",
          )}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <input
            type="file"
            accept={extensions.join(",")}
            disabled={disabled}
            onChange={(event) => {
              void readFile(event.target.files?.[0]);
              // Lets the same file be chosen again after it is corrected.
              event.target.value = "";
            }}
            aria-label={`Choose a file: ${label}`}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          <div className="space-y-4 pointer-events-none">
            <CardIcon className="mx-auto w-12 h-12 [&_svg]:w-6 [&_svg]:h-6">
              <FileIcon />
            </CardIcon>
            <div>
              <p className="type-label mb-1">
                {dragging ? "Drop your file here" : "Choose a file or drag it here"}
              </p>
              <p className="type-caption">Supports {extensions.join(", ")} files</p>
            </div>
            <span className="btn btn-subtle btn-md">
              <FolderOpen className="w-4 h-4" aria-hidden />
              Browse files
            </span>
          </div>
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

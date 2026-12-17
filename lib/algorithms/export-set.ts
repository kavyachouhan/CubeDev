import { toCsv } from "@/lib/wca-tools/csv";
import { SET_FILE_FORMAT } from "./import-set";

export interface ExportableSet {
  name: string;
  description: string | null;
  algorithms: Array<{
    name: string;
    notation: string;
    notes: string | null;
    setName: string;
    /** Set for library cases, so importing links back to them. */
    caseId: string | null;
  }>;
}

export type SetFileType = "json" | "csv";

/** File contents that `parseSetFile` reads back. */
export function serializeSet(set: ExportableSet, type: SetFileType): string {
  if (type === "csv") {
    // One line per algorithm, so any spreadsheet or text tool can read it.
    const oneLine = (text: string) => text.replace(/\s*\r?\n\s*/g, " ");
    return toCsv(
      ["name", "notation", "notes", "set"],
      set.algorithms.map((a) => [
        oneLine(a.name),
        oneLine(a.notation),
        oneLine(a.notes ?? ""),
        a.setName,
      ]),
    );
  }
  return JSON.stringify(
    {
      format: SET_FILE_FORMAT,
      version: 2,
      name: set.name,
      description: set.description ?? undefined,
      exportedAt: new Date().toISOString(),
      algorithms: set.algorithms.map((a) => ({
        name: a.name,
        notation: a.notation,
        notes: a.notes ?? undefined,
        set: a.setName,
        caseId: a.caseId ?? undefined,
      })),
    },
    null,
    2,
  );
}

/** A small file showing what an import expects. */
export const TEMPLATE_CSV = toCsv(
  ["name", "notation", "notes"],
  [
    ["T Perm", "R U R' U' R' F R2 U' R' U' R U R' F'", "Headlights on the left"],
    ["Sexy move x3", "(R U R' U')3", ""],
  ],
);

export function setFileName(name: string, type: SetFileType): string {
  const stem = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${stem || "algorithms"}.${type}`;
}

/** Saves text as a file from the browser. */
export function downloadText(contents: string, fileName: string, type: SetFileType) {
  const mime = type === "csv" ? "text/csv" : "application/json";
  const url = URL.createObjectURL(new Blob([contents], { type: `${mime};charset=utf-8` }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

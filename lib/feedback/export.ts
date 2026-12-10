import { formatAnswer } from "./analytics";
import type { Answers, FeedbackField } from "./types";

/*
 * CSV/JSON export of feedback responses. Pure, so quoting and spreadsheet
 * formula-injection handling are unit tested.
 */

export interface ExportRow {
  _id: string;
  createdAt: number;
  userName?: string;
  userWcaId?: string;
  route?: string;
  reviewStatus: string;
  formVersion: number | null;
  answers: Answers;
}

/** Quote per RFC 4180 and neutralise values a spreadsheet would run as a formula. */
export function csvCell(value: unknown): string {
  let text = value === undefined || value === null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(fields: FeedbackField[], rows: ExportRow[]): string {
  const headers = ["Submitted at", "User", "WCA ID", "Route", "Status", "Form version", ...fields.map((f) => f.label)];
  const lines = rows.map((r) =>
    [
      new Date(r.createdAt).toISOString(),
      r.userName ?? "Anonymous",
      r.userWcaId ?? "",
      r.route ?? "",
      r.reviewStatus,
      r.formVersion ?? "legacy",
      ...fields.map((f) => formatAnswer(f, r.answers[f.id])),
    ]
      .map(csvCell)
      .join(","),
  );
  return [headers.map(csvCell).join(","), ...lines].join("\r\n");
}

export function downloadFile(content: string, filename: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

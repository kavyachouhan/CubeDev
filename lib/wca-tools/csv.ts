/**
 * RFC 4180 CSV with spreadsheet formula-injection protection: string cells
 * starting with =, +, -, @, tab or carriage return are prefixed with a single
 * quote so spreadsheet apps treat them as text. Result times with minutes are
 * kept as text so Excel doesn't reformat them (see RESULT_TIME).
 */

export type CsvCell = string | number | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * A result time with minutes, e.g. "1:29.24", "10:00" or "1:02:03.45".
 * Excel converts these to clock times ("01:29.2"), so they are written as
 * ="1:29.24", which every spreadsheet shows as the exact text. Only digits,
 * colons and a decimal point can match, so this can't carry a real formula.
 */
const RESULT_TIME = /^\d{1,3}(:\d{2}){1,2}(\.\d{1,2})?$/;

export function escapeCsvCell(cell: CsvCell): string {
  if (cell === null || cell === undefined) return "";
  if (typeof cell === "number") {
    return Number.isFinite(cell) ? String(cell) : "";
  }
  if (RESULT_TIME.test(cell)) return `"=""${cell}"""`;
  const text = FORMULA_START.test(cell) ? `'${cell}` : cell;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(headers: readonly string[], rows: readonly CsvCell[][]): string {
  return [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(","))
    .join("\r\n");
}

/** Safe file name stem: letters, digits, dashes and underscores. */
export function csvFileName(...parts: string[]): string {
  const stem = parts
    .join("-")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return `${stem || "export"}.csv`;
}

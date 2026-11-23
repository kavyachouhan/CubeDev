/**
 * Saves CSV text as a file. Starts with a UTF-8 byte order mark: without it
 * Excel reads the file as ANSI and shows "—" (no result) as "â€”".
 */
export function downloadCsv({ fileName, content }: { fileName: string; content: string }): void {
  const url = URL.createObjectURL(
    new Blob(["﻿", content], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

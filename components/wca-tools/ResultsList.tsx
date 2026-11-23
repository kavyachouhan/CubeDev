import { Fragment } from "react";
import type { ReactNode } from "react";
import { Table } from "@/components/ui";
import { cx } from "@/lib/cx";

export interface ResultsColumn<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  align?: "left" | "right" | "center";
  /** Extra classes for the desktop cell. */
  className?: string;
  /**
   * Where the column goes on phones:
   *  - "title": the row's left heading (one column),
   *  - "value": right-aligned headline value (one column),
   *  - "caption": part of the one-line caption under the title,
   *  - "wide": full-width block under the title (e.g. wrapping badges),
   *  - "hidden": desktop only.
   */
  mobile: "title" | "value" | "caption" | "wide" | "hidden";
  /** Override the mobile rendering. Return null to skip a caption part. */
  renderMobile?: (row: T) => ReactNode;
  /** Prefix a caption part with the column header (default true). */
  captionLabel?: boolean;
  /** Caption columns on the same line are joined with "·"; lines stack. */
  captionLine?: number;
  /** Title column only: icon shown beside the title and caption on phones. */
  icon?: (row: T) => ReactNode;
}

interface ResultsListProps<T> {
  caption: string;
  columns: ResultsColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  /** Dim rows with nothing to show, e.g. events without a result. */
  rowMuted?: (row: T) => boolean;
}

/** Groups caption parts by `captionLine`, in line order. */
function captionLines<T>(parts: { col: ResultsColumn<T>; node: ReactNode }[]) {
  const lines = new Map<number, typeof parts>();
  for (const part of parts) {
    const line = part.col.captionLine ?? 0;
    lines.set(line, [...(lines.get(line) ?? []), part]);
  }
  return [...lines.entries()].sort(([a], [b]) => a - b).map(([, line]) => line);
}

/**
 * Result data as a table from `md` and as a compact divided list below it:
 * title and value on one line, details as one caption line. A phone never
 * gets a squeezed or sideways-scrolling table.
 */
export function ResultsList<T>({ caption, columns, rows, rowKey, rowMuted }: ResultsListProps<T>) {
  const title = columns.find((c) => c.mobile === "title");
  const value = columns.find((c) => c.mobile === "value");
  const captions = columns.filter((c) => c.mobile === "caption");
  const wide = columns.filter((c) => c.mobile === "wide");
  const mobile = (col: ResultsColumn<T>, row: T) => (col.renderMobile ?? col.render)(row);

  return (
    <>
      <Table.Scroll className="hidden md:block">
        <Table>
          <caption className="sr-only">{caption}</caption>
          <Table.Head>
            <Table.Row>
              {columns.map((col) => (
                <Table.HeaderCell key={col.key} align={col.align}>
                  {col.header}
                </Table.HeaderCell>
              ))}
            </Table.Row>
          </Table.Head>
          <Table.Body>
            {rows.map((row) => (
              <Table.Row key={rowKey(row)} className={rowMuted?.(row) ? "opacity-60" : undefined}>
                {columns.map((col) => (
                  <Table.Cell key={col.key} align={col.align} className={col.className}>
                    {col.render(row)}
                  </Table.Cell>
                ))}
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      </Table.Scroll>

      <ul
        className="md:hidden rounded-(--radius-control) border border-(--border) bg-(--surface-elevated) divide-y divide-(--border)"
        aria-label={caption}
      >
        {rows.map((row) => {
          const parts = captions
            .map((col) => ({ col, node: mobile(col, row) }))
            .filter(({ node }) => node !== null && node !== undefined && node !== "");
          return (
            <li key={rowKey(row)} className={cx("px-3 py-2.5", rowMuted?.(row) && "opacity-60")}>
              <div className="flex items-center justify-between gap-3">
                {title?.icon && <div className="shrink-0">{title.icon(row)}</div>}
                <div className="min-w-0 flex-1">
                  {title && mobile(title, row)}
                  {captionLines(parts).map((line, n) => (
                    // Wraps rather than truncates: these are the numbers people came for.
                    <p key={n} className="type-caption mt-0.5 wrap-break-word">
                      {line.map(({ col, node }, i) => (
                        <Fragment key={col.key}>
                          {i > 0 && <span aria-hidden> · </span>}
                          {col.captionLabel !== false && <span>{col.header} </span>}
                          <span className="text-(--text-secondary)">{node}</span>
                        </Fragment>
                      ))}
                    </p>
                  ))}
                </div>
                {value && (
                  <div className="shrink-0 type-time text-sm text-(--text-primary)">{mobile(value, row)}</div>
                )}
              </div>
              {wide.map((col) => (
                <div key={col.key} className="mt-2">
                  {mobile(col, row)}
                </div>
              ))}
            </li>
          );
        })}
      </ul>
    </>
  );
}

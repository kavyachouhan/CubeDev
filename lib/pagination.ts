/**
 * Pure page maths shared by every paginated list (client-sliced or
 * server-paged). Kept free of React so it can be unit-tested in node and
 * reused by `usePagination` and `PaginationFooter` alike.
 */

export interface PageRange {
  /** 1-based page, clamped into `[1, totalPages]`. */
  page: number;
  /** Always >= 1, so an empty list still reads as "page 1 of 1". */
  totalPages: number;
  /** 0-based inclusive start index into the full list. */
  start: number;
  /** 0-based exclusive end index into the full list. */
  end: number;
}

/** Coerce a possibly bad number (NaN, negative, fractional) into a safe int. */
function toNonNegativeInt(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/**
 * Resolve the visible slice for `page` of a `total`-item list.
 *
 * Invalid input never throws: a page past the end clamps to the last page,
 * and a non-positive `pageSize` is a programming error, so it is reported
 * and treated as 1 rather than dividing by zero in production.
 */
export function getPageRange(
  page: number,
  total: number,
  pageSize: number,
): PageRange {
  let size = toNonNegativeInt(pageSize);
  if (size === 0) {
    if (process.env.NODE_ENV !== "production") {
      console.error(`[pagination] pageSize must be > 0, got ${pageSize}`);
    }
    size = 1;
  }
  const count = toNonNegativeInt(total);
  const totalPages = Math.max(1, Math.ceil(count / size));
  const current = Math.min(Math.max(1, toNonNegativeInt(page) || 1), totalPages);
  const start = (current - 1) * size;
  return {
    page: current,
    totalPages,
    start,
    end: Math.min(start + size, count),
  };
}

/** Human-readable "Showing 1–12 of 40 cubers" summary. */
export function formatPageSummary(
  range: Pick<PageRange, "start" | "end">,
  total: number,
  itemLabel: string,
): string {
  const count = toNonNegativeInt(total);
  if (count === 0) return `No ${itemLabel}`;
  return `Showing ${range.start + 1}–${range.end} of ${count.toLocaleString()} ${itemLabel}`;
}

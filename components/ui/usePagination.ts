"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getPageRange } from "@/lib/pagination";

export interface UsePaginationOptions {
  /** Number of items in the full (already filtered) list. */
  total: number;
  /** Items per page; must be > 0. */
  pageSize: number;
  /**
   * Values that, when any changes, send the user back to page 1, typically
   * the active filters and search query. Compared shallowly by identity.
   */
  resetKeys?: readonly unknown[];
}

/**
 * Client-side pagination state for a list that is already in memory.
 *
 * Pair it with `PaginationFooter` for the standard look:
 *
 *   const pager = usePagination({ total: rows.length, pageSize: 20, resetKeys: [filter] });
 *   pager.slice(rows).map(...)
 *   <PaginationFooter {...pager.footerProps} total={rows.length} itemLabel="rooms" />
 *
 * The page is clamped on every render, so a list that shrinks under the user
 * (a filter, a deletion, a live Convex update) never strands them on an empty
 * page.
 */
export function usePagination({
  total,
  pageSize,
  resetKeys = [],
}: UsePaginationOptions) {
  const [requestedPage, setRequestedPage] = useState(1);
  const { page, totalPages, start, end } = getPageRange(
    requestedPage,
    total,
    pageSize,
  );

  // Reset to page 1 when the filters change. A serialised key keeps the
  // dependency list stable even though callers pass a fresh array each render.
  const resetSignature = JSON.stringify(resetKeys);
  const lastSignature = useRef(resetSignature);
  useEffect(() => {
    if (lastSignature.current === resetSignature) return;
    lastSignature.current = resetSignature;
    setRequestedPage(1);
  }, [resetSignature]);

  const setPage = useCallback((page: number) => setRequestedPage(page), []);

  const slice = useCallback(
    <T>(items: readonly T[]): T[] => items.slice(start, end),
    [start, end],
  );

  return useMemo(
    () => ({
      page,
      totalPages,
      start,
      end,
      pageSize,
      setPage,
      slice,
      /** Spread into `PaginationFooter`. */
      footerProps: { page, totalPages, pageSize, onChange: setPage },
    }),
    [page, totalPages, start, end, pageSize, setPage, slice],
  );
}

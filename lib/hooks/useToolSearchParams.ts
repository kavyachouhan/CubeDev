"use client";

import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * Tool inputs live in the URL (?id=, ?scope=, …) so a result can be shared
 * and survives a refresh. Updates replace the history entry and don't scroll.
 */
export function useToolSearchParams() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const get = useCallback((name: string) => searchParams.get(name), [searchParams]);

  const set = useCallback(
    (updates: Record<string, string | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [name, value] of Object.entries(updates)) {
        if (value === null || value === "") next.delete(name);
        else next.set(name, value);
      }
      const query = next.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  return { get, set };
}

/** A WCA ID from the URL, normalized; null when absent or malformed. */
export function readWcaIdParam(raw: string | null): string | null {
  if (!raw) return null;
  const id = raw.trim().toUpperCase();
  return /^\d{4}[A-Z]{4}\d{2}$/.test(id) ? id : null;
}

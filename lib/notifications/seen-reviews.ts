"use client";

import { useCallback, useEffect, useState } from "react";

/*
 * Which due reviews were already on screen in the bell, so its badge only
 * counts new ones. Kept per browser; it is a display detail.
 */

const KEY = "cubedev-seen-algorithm-notification-ids";
const CHANGED_EVENT = "cubedev-seen-reviews-changed";

function read(): Set<string> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return new Set(Array.isArray(stored) ? stored.filter((id) => typeof id === "string") : []);
  } catch {
    // Blocked or damaged storage: every review counts as new.
    return new Set();
  }
}

export function markReviewsSeen(ids: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    // Storage blocked: the badge keeps its count.
  }
  window.dispatchEvent(new Event(CHANGED_EVENT));
}

export function useSeenReviews(): Set<string> {
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const refresh = useCallback(() => setSeen(read()), []);
  useEffect(() => {
    refresh();
    window.addEventListener(CHANGED_EVENT, refresh);
    return () => window.removeEventListener(CHANGED_EVENT, refresh);
  }, [refresh]);
  return seen;
}

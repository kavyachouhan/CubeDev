"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type ToolQueryState<T> =
  | { status: "idle"; data: undefined; error: undefined }
  | { status: "loading"; data: undefined; error: undefined }
  | { status: "success"; data: T; error: undefined }
  | { status: "error"; data: undefined; error: unknown };

/**
 * Runs `load` whenever `key` changes and tracks loading, success and error.
 * A null key means there's nothing to load yet (idle). Superseded requests
 * are aborted, so a slow earlier lookup can't overwrite a newer one.
 */
export function useWcaToolQuery<T>(
  key: string | null,
  load: (signal: AbortSignal) => Promise<T>,
): ToolQueryState<T> & { retry: () => void } {
  const [state, setState] = useState<ToolQueryState<T>>({
    status: "idle",
    data: undefined,
    error: undefined,
  });
  const [attempt, setAttempt] = useState(0);
  // The latest loader, so callers can pass an inline function.
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (key === null) {
      setState({ status: "idle", data: undefined, error: undefined });
      return;
    }
    const controller = new AbortController();
    setState({ status: "loading", data: undefined, error: undefined });
    loadRef
      .current(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setState({ status: "success", data, error: undefined });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", data: undefined, error });
        }
      });
    return () => controller.abort();
  }, [key, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, retry };
}

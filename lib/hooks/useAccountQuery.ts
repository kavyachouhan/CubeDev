"use client";

import { useRef } from "react";
import { useConvexAuth, useQuery, type OptionalRestArgsOrSkip } from "convex/react";
import {
  getFunctionName,
  type FunctionArgs,
  type FunctionReference,
  type FunctionReturnType,
} from "convex/server";

/**
 * `useQuery` for the signed-in user's own data.
 *
 * - Waits until Convex has confirmed the sign-in. Asked earlier, or after the
 *   session has ended, these queries fail with "Not authenticated" and take
 *   the whole page down.
 * - Keeps the last answer while a dropped connection signs back in, so the
 *   page doesn't fall back to a skeleton in the middle of something.
 */
export function useAccountQuery<Query extends FunctionReference<"query">>(
  query: Query,
  args: FunctionArgs<Query> | "skip",
): FunctionReturnType<Query> | undefined {
  const { isAuthenticated } = useConvexAuth();
  const live = useQuery(
    query,
    ...([isAuthenticated ? args : "skip"] as unknown as OptionalRestArgsOrSkip<Query>),
  );

  const key = args === "skip" ? null : `${getFunctionName(query)}:${JSON.stringify(args)}`;
  const last = useRef<{ key: string; value: FunctionReturnType<Query> } | null>(null);
  if (live !== undefined && key !== null) last.current = { key, value: live };
  if (live !== undefined || isAuthenticated || key === null) return live;
  return last.current?.key === key ? last.current.value : undefined;
}

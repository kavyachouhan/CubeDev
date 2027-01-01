"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { publicConfig } from "@/lib/config";
import { checkSession } from "@/lib/session-check";

const convex = new ConvexReactClient(publicConfig.convexUrl);

/** Retry delays after the session check couldn't reach the server. */
const SESSION_RETRY_MS = [2_000, 5_000, 15_000, 30_000, 60_000];

function useCubeDevAuth() {
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  // Bumped after a network outage so Convex asks for a fresh token: a token
  // request that failed offline leaves the client signed out until then.
  const [authEpoch, setAuthEpoch] = useState(0);
  const unreachable = useRef(false);
  const retryAttempt = useRef(0);
  const retryTimer = useRef<number | null>(null);
  const checking = useRef(false);
  const recheck = useRef(false);

  const refreshSession = useCallback(async () => {
    // One check at a time; a request made meanwhile runs once it finishes.
    if (checking.current) {
      recheck.current = true;
      return;
    }
    checking.current = true;
    if (retryTimer.current !== null) {
      window.clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }
    const session = await checkSession();
    checking.current = false;
    if (session.status !== "unknown") {
      setIsAuthenticated(session.status === "signed-in");
      setIsLoading(false);
      if (unreachable.current) setAuthEpoch((n) => n + 1);
      unreachable.current = false;
      retryAttempt.current = 0;
    } else {
      // The server couldn't be reached (offline): that says nothing about
      // the session. Keep the last answer and check again shortly, rather
      // than signing the user out of Convex until the next reload.
      unreachable.current = true;
      const delay =
        SESSION_RETRY_MS[Math.min(retryAttempt.current, SESSION_RETRY_MS.length - 1)];
      retryAttempt.current += 1;
      retryTimer.current = window.setTimeout(() => void refreshSession(), delay);
    }
    if (recheck.current) {
      recheck.current = false;
      void refreshSession();
    }
  }, []);

  useEffect(() => {
    void refreshSession();
    const onUserUpdated = () => {
      void refreshSession();
    };
    const onReachable = () => {
      if (unreachable.current) void refreshSession();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") onReachable();
    };
    window.addEventListener("userUpdated", onUserUpdated);
    window.addEventListener("online", onReachable);
    document.addEventListener("visibilitychange", onVisible);
    // The Convex socket reconnecting is the surest sign the network is back.
    const unsubscribe = convex.subscribeToConnectionState((state) => {
      if (state.isWebSocketConnected) onReachable();
    });
    return () => {
      window.removeEventListener("userUpdated", onUserUpdated);
      window.removeEventListener("online", onReachable);
      document.removeEventListener("visibilitychange", onVisible);
      unsubscribe();
      if (retryTimer.current !== null) window.clearTimeout(retryTimer.current);
    };
  }, [refreshSession]);

  const fetchAccessToken = useCallback(
    async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
      try {
        const url = forceRefreshToken
          ? "/api/auth/convex-token?refresh=1"
          : "/api/auth/convex-token";
        const response = await fetch(url, { credentials: "include" });
        if (!response.ok) {
          return null;
        }
        const data: { token?: string } = await response.json();
        return data.token ?? null;
      } catch {
        unreachable.current = true;
        return null;
      }
    },
    // A new function identity makes ConvexProviderWithAuth fetch a token again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [authEpoch],
  );

  return { isLoading, isAuthenticated, fetchAccessToken };
}

export function ConvexClientProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ConvexProviderWithAuth client={convex} useAuth={useCubeDevAuth}>
      {children}
    </ConvexProviderWithAuth>
  );
}

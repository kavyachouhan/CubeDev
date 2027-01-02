"use client";

import { useEffect, useRef, useState } from "react";
import { useConvexAuth, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { logger } from "@/lib/logger";
import { CLICK_PARAM } from "@/lib/notifications/types";

/**
 * Records that a push notification opened this page. The service worker can't
 * sign in to Convex, so the notification's link carries its id instead; it is
 * taken out of the address bar at once so it isn't shared or bookmarked.
 */
export function NotificationClickTracker() {
  const { isAuthenticated } = useConvexAuth();
  const recordClick = useMutation(api.notifications.recordClick);
  const [clicked, setClicked] = useState<string | null>(null);
  const recorded = useRef<string | null>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get(CLICK_PARAM);
    if (!id) return;
    url.searchParams.delete(CLICK_PARAM);
    window.history.replaceState(window.history.state, "", url);
    setClicked(id);
  }, []);

  useEffect(() => {
    if (!clicked || !isAuthenticated || recorded.current === clicked) return;
    recorded.current = clicked;
    recordClick({ id: clicked }).catch((error) =>
      logger.warn("notifications.click_failed", { error: String(error) }),
    );
  }, [clicked, isAuthenticated, recordClick]);

  return null;
}

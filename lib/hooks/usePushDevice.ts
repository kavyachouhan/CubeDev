"use client";

import { useCallback, useEffect, useState } from "react";
import { useConvex } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useUser } from "@/components/UserProvider";
import {
  currentSubscription,
  describeSubscription,
  PUSH_CHANGED_EVENT,
  pushSupport,
  setPushOffHere,
  subscribeBrowser,
  unsubscribeBrowser,
  type PushSupport,
} from "@/lib/notifications/push-client";

interface PushDeviceState {
  /** Null until the browser has been asked. */
  support: PushSupport | null;
  permission: NotificationPermission;
  subscribed: boolean;
}

/** Push on this browser: where it stands, and turning it on or off. */
export function usePushDevice() {
  const convex = useConvex();
  const { user } = useUser();
  const userId = user?.convexId;
  const [state, setState] = useState<PushDeviceState>({
    support: null,
    permission: "default",
    subscribed: false,
  });

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      const support = pushSupport();
      const subscription = await currentSubscription().catch(() => null);
      if (cancelled) return;
      setState({
        support,
        permission: support === "supported" ? Notification.permission : "default",
        subscribed: subscription !== null,
      });
    };
    void refresh();
    const onChange = () => void refresh();
    window.addEventListener(PUSH_CHANGED_EVENT, onChange);
    return () => {
      cancelled = true;
      window.removeEventListener(PUSH_CHANGED_EVENT, onChange);
    };
  }, []);

  /** Subscribes and saves this browser. Permission must already be granted. */
  const register = useCallback(async () => {
    if (!userId) throw new Error("Not signed in");
    const key = await convex.query(api.pushNotifications.getVapidPublicKey, {});
    if (!key) throw new Error("Push is not configured");
    const subscription = await subscribeBrowser(key);
    await convex.mutation(api.pushNotifications.saveSubscription, {
      userId: userId as Id<"users">,
      ...describeSubscription(subscription),
    });
    window.dispatchEvent(new Event(PUSH_CHANGED_EVENT));
  }, [convex, userId]);

  /** Asks for permission if needed. Resolves with what the user answered. */
  const enable = useCallback(async (): Promise<NotificationPermission> => {
    const permission = await Notification.requestPermission();
    if (permission === "granted") {
      await register();
      setPushOffHere(false);
    }
    window.dispatchEvent(new Event(PUSH_CHANGED_EVENT));
    return permission;
  }, [register]);

  const disable = useCallback(async () => {
    setPushOffHere(true);
    const endpoint = await unsubscribeBrowser();
    if (endpoint) await convex.mutation(api.pushNotifications.removeSubscription, { endpoint });
    window.dispatchEvent(new Event(PUSH_CHANGED_EVENT));
  }, [convex]);

  return { ...state, register, enable, disable };
}

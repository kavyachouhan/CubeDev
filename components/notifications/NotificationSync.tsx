"use client";

import { useEffect, useRef } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useUser } from "@/components/UserProvider";
import { useAccountQuery } from "@/lib/hooks/useAccountQuery";
import { usePushDevice } from "@/lib/hooks/usePushDevice";
import { logger } from "@/lib/logger";
import { clearDeviceSettings, readDeviceSettings } from "@/lib/notifications/device-settings";
import { deviceTimeZone, isPushOffHere } from "@/lib/notifications/push-client";

/**
 * Keeps the server's picture of this device right while Cube Lab is open: its
 * time zone, its push subscription, and settings older versions stored here.
 * It never notifies anyone; the server does that. All of it is background work
 * that the next visit repeats, so a failure is logged and not shown.
 */
export function NotificationSync() {
  const { user } = useUser();
  const userId = user?.convexId;
  const preferences = useAccountQuery(
    api.notifications.getPreferences,
    userId ? {} : "skip",
  );
  const importSettings = useMutation(api.notifications.importDevicePreferences);
  const syncTimeZone = useMutation(api.notifications.syncTimeZone);
  const { support, permission, register } = usePushDevice();
  const importedFor = useRef<string | null>(null);
  /** Saving a device creates the account's settings, so the import goes first. */
  const imported = useRef<Promise<void>>(Promise.resolve());
  const registeredFor = useRef<string | null>(null);

  const loaded = preferences !== undefined;
  const saved = preferences?.saved ?? false;

  useEffect(() => {
    if (!userId || !loaded || importedFor.current === userId) return;
    importedFor.current = userId;
    const stored = saved ? null : readDeviceSettings();
    imported.current = (async () => {
      try {
        if (stored) await importSettings(stored);
        clearDeviceSettings();
      } catch (error) {
        logger.warn("notifications.import_failed", { error: String(error) });
      }
    })();
  }, [userId, loaded, saved, importSettings]);

  // Travelling: reminders follow the device unless the user picked a zone.
  const savedZone =
    preferences?.timeZoneMode === "auto" && (saved || preferences.devices > 0)
      ? preferences.timeZone
      : undefined;
  useEffect(() => {
    if (savedZone === undefined) return;
    const sync = () => {
      const timeZone = deviceTimeZone();
      if (document.visibilityState !== "visible" || !timeZone || timeZone === savedZone) return;
      syncTimeZone({ timeZone }).catch((error) =>
        logger.warn("notifications.time_zone_failed", { error: String(error) }),
      );
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, [savedZone, syncTimeZone]);

  // Browsers replace subscriptions, accounts share browsers, and some people
  // allowed notifications before push existed: save the current one each visit.
  useEffect(() => {
    if (!userId || !loaded || registeredFor.current === userId) return;
    if (support !== "supported" || permission !== "granted" || isPushOffHere()) return;
    registeredFor.current = userId;
    void (async () => {
      await imported.current;
      try {
        // No worker means development, where push is only set up on request.
        if (!(await navigator.serviceWorker.getRegistration("/"))) return;
        await register();
      } catch (error) {
        logger.warn("notifications.register_failed", { error: String(error) });
      }
    })();
  }, [userId, loaded, support, permission, register]);

  return null;
}

"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { Bell, BellRing, Clock } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { useIsOffline } from "@/components/offline/OfflineSyncProvider";
import { useUser } from "@/components/UserProvider";
import { Alert } from "@/components/ui/Alert";
import { Card, CardHeader } from "@/components/ui/Card";
import {
  DateTimePicker,
  fromTimeInputValue,
  toTimeInputValue,
} from "@/components/ui/DateTimePicker";
import { SelectMenu } from "@/components/ui/Menu";
import { SettingGroup } from "@/components/ui/SettingGroup";
import { SettingRow } from "@/components/ui/SettingRow";
import { Skeleton } from "@/components/ui/Skeleton";
import { SwitchRow } from "@/components/ui/Switch";
import { useToast } from "@/components/ui/Toast";
import { useAccountQuery } from "@/lib/hooks/useAccountQuery";
import { usePushDevice } from "@/lib/hooks/usePushDevice";
import { logger } from "@/lib/logger";
import { notificationErrorMessage } from "@/lib/notifications/error-message";
import { deviceTimeZone } from "@/lib/notifications/push-client";
import type { NotificationCategory } from "@/lib/notifications/types";

const AUTOMATIC = "auto";

const CATEGORY_ROWS: Array<{ id: NotificationCategory; label: string; description: string }> = [
  {
    id: "algorithms",
    label: "Algorithm Reviews",
    description: "When algorithms are ready to review",
  },
  {
    id: "practice",
    label: "Practice Reminders",
    description: "A nudge on days you haven't practiced yet",
  },
  {
    id: "streak",
    label: "Streak Alerts",
    description: "A heads-up before your practice streak ends",
  },
  {
    id: "weekly",
    label: "Weekly Summary",
    description: "See how your week of practice went",
  },
  {
    id: "goals",
    label: "Goal Progress",
    description: "When you get closer to your goal",
  },
  {
    id: "announcements",
    label: "Announcements",
    description: "New features and updates from CubeDev",
  },
];

/** "Asia/Kolkata" reads as "Kolkata", "America/Argentina/Salta" as "Salta, Argentina". */
function zoneLabel(zone: string): string {
  const [, ...place] = zone.replace(/_/g, " ").split("/");
  return place.length > 0 ? place.reverse().join(", ") : zone;
}

/** Every zone the browser knows, plus the ones in use that it may name differently. */
function timeZoneOptions(inUse: string[]) {
  const known =
    typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return [...new Set([...known, ...inUse])]
    .map((zone) => ({
      value: zone,
      label: zoneLabel(zone),
      // Searching finds the region too, e.g. "Asia".
      textLabel: `${zoneLabel(zone)} ${zone}`,
      description: zone.split("/")[0],
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** Push on this device, when reminders arrive, and what they are about. */
export default function NotificationSettings() {
  const { user } = useUser();
  const toast = useToast();
  const device = usePushDevice();
  // Offline the account's settings may never load; the page says so above.
  const offline = useIsOffline();
  const preferences = useAccountQuery(
    api.notifications.getPreferences,
    user?.convexId ? {} : "skip",
  );
  const updatePreferences = useMutation(api.notifications.updatePreferences);
  const timeId = useId();
  const zoneId = useId();
  const [switching, setSwitching] = useState(false);
  const [deviceZone, setDeviceZone] = useState<string>();
  useEffect(() => setDeviceZone(deviceTimeZone()), []);

  const savedZone = preferences?.timeZone;
  const zones = useMemo(
    () => timeZoneOptions([savedZone, deviceZone].filter((z) => z !== undefined)),
    [savedZone, deviceZone],
  );

  if (!user) return null;

  const save = async (update: Parameters<typeof updatePreferences>[0]) => {
    try {
      await updatePreferences(update);
    } catch (error) {
      logger.error("notifications.save_failed", { error: String(error) });
      toast.error(notificationErrorMessage(error, "Couldn't save your notification settings"));
    }
  };

  const switchDevice = async (on: boolean) => {
    setSwitching(true);
    try {
      if (on) await device.enable();
      else await device.disable();
    } catch (error) {
      logger.error("notifications.device_failed", { on, error: String(error) });
      toast.error(
        notificationErrorMessage(
          error,
          `Couldn't turn ${on ? "on" : "off"} notifications. Please try again.`,
        ),
      );
    } finally {
      setSwitching(false);
    }
  };

  const loading = device.support === null || (preferences === undefined && !offline);
  // Someone who uses push elsewhere can adjust it from here too.
  const showOptions = preferences && (device.subscribed || preferences.devices > 0);

  return (
    <Card variant="static">
      <CardHeader title="Notifications" description="Choose what you hear about and when" />

      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-18 w-full rounded-(--radius-control)" />
          <Skeleton className="h-40 w-full rounded-(--radius-panel)" />
        </div>
      ) : (
        <div className="space-y-4">
          {device.support === "needs-install" ? (
            <Alert tone="info" title="Install CubeDev to turn on notifications">
              In Safari, open the Share menu and select Add to Home Screen.
            </Alert>
          ) : device.support === "unsupported" ? (
            <Alert tone="info">Notifications aren&apos;t available in this browser.</Alert>
          ) : device.permission === "denied" ? (
            <Alert tone="warning" title="Notifications are blocked">
              Allow notifications for CubeDev in your browser settings.
            </Alert>
          ) : (
            <SwitchRow
              icon={<Bell />}
              label="Push Notifications"
              description="Get notified on this device"
              checked={device.subscribed}
              disabled={switching}
              onChange={(on) => void switchDevice(on)}
            />
          )}

          {showOptions && (
            <>
              <SettingGroup title="Schedule" icon={<Clock />}>
                <div className="divide-y divide-(--border)">
                  <SettingRow
                    className="py-3"
                    label={<label htmlFor={timeId}>Reminder Time</label>}
                    control={
                      <div className="w-36 sm:w-48">
                        <DateTimePicker
                          id={timeId}
                          mode="time"
                          size="sm"
                          clearable={false}
                          minuteStep={15}
                          label="Reminder time"
                          value={fromTimeInputValue(preferences.time)}
                          onChange={(value) => void save({ time: toTimeInputValue(value) })}
                        />
                      </div>
                    }
                  />
                  <SettingRow
                    className="py-3"
                    label={<label htmlFor={zoneId}>Time Zone</label>}
                    control={
                      <div className="w-36 sm:w-48">
                        <SelectMenu
                          id={zoneId}
                          label="Time zone"
                          size="sm"
                          searchable
                          searchPlaceholder="Search cities"
                          placement="bottom-end"
                          value={
                            preferences.timeZoneMode === "auto" ? AUTOMATIC : preferences.timeZone
                          }
                          options={[
                            {
                              value: AUTOMATIC,
                              label: "Automatic",
                              description: zoneLabel(deviceZone ?? preferences.timeZone),
                            },
                            ...zones,
                          ]}
                          onChange={(zone) =>
                            void save(
                              zone === AUTOMATIC
                                ? { timeZoneMode: "auto", timeZone: deviceZone }
                                : { timeZoneMode: "manual", timeZone: zone },
                            )
                          }
                        />
                      </div>
                    }
                  />
                </div>
              </SettingGroup>

              <SettingGroup title="Notify me about" icon={<BellRing />}>
                <div className="divide-y divide-(--border)">
                  {CATEGORY_ROWS.map(({ id, label, description }) => (
                    <SwitchRow
                      key={id}
                      variant="plain"
                      className="py-3"
                      label={label}
                      description={description}
                      checked={preferences.categories[id]}
                      onChange={(on) => void save({ categories: { [id]: on } })}
                    />
                  ))}
                </div>
              </SettingGroup>
            </>
          )}
        </div>
      )}
    </Card>
  );
}

/**
 * Settings that earlier versions kept in this browser. They are offered to the
 * account once (the server keeps its own if it has any) and then removed.
 */

import { dismissPrompt } from "./push-client";
import type { CategorySwitches } from "./types";

const PREFERENCES_KEY = "cubedev-notification-preferences";
/** Left by the in-page reminders and inbox that the server now handles. */
const OBSOLETE_KEYS = [
  "cubedev-in-app-notifications",
  "cubedev-last-streak-alert",
  "cubedev-last-goal-progress",
  "cubedev-last-daily-reminder",
];

export interface DeviceSettings {
  time?: string;
  categories: Partial<CategorySwitches>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** Reads the stored JSON, ignoring anything that isn't the expected type. */
export function parseDeviceSettings(stored: string | null): DeviceSettings | null {
  if (!stored) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch {
    // Damaged data holds nothing worth keeping.
    return null;
  }
  if (!isRecord(parsed)) return null;
  const coaching = isRecord(parsed.coaching) ? parsed.coaching : {};

  const categories: Partial<CategorySwitches> = {};
  const copy = (name: keyof CategorySwitches, value: unknown) => {
    if (typeof value === "boolean") categories[name] = value;
  };
  copy("algorithms", parsed.algorithmReminders);
  copy("practice", coaching.dailyPracticeReminder);
  copy("streak", coaching.streakAlerts);
  copy("weekly", coaching.weeklySummary);
  copy("goals", coaching.goalProgressUpdates);

  const time = coaching.dailyPracticeTime;
  const validTime =
    typeof time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : undefined;
  if (!validTime && Object.keys(categories).length === 0) return null;
  return { time: validTime, categories };
}

export function readDeviceSettings(): DeviceSettings | null {
  try {
    return parseDeviceSettings(localStorage.getItem(PREFERENCES_KEY));
  } catch {
    // Storage blocked: there is nothing to carry over.
    return null;
  }
}

/** Removes them, remembering only that the user declined to turn push on. */
export function clearDeviceSettings() {
  try {
    if (/"showPrompt":\s*false/.test(localStorage.getItem(PREFERENCES_KEY) ?? "")) dismissPrompt();
    for (const key of [PREFERENCES_KEY, ...OBSOLETE_KEYS]) localStorage.removeItem(key);
  } catch {
    // Storage blocked: nothing was stored either.
  }
}

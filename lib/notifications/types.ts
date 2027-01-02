/**
 * The vocabulary of CubeDev notifications, shared by the server, the settings
 * screen, the bell and the admin console.
 */

/** What a user can switch on or off. */
export const NOTIFICATION_CATEGORIES = [
  "algorithms",
  "practice",
  "streak",
  "weekly",
  "goals",
  "announcements",
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];
export type CategorySwitches = Record<NotificationCategory, boolean>;

/** Everything starts on: nothing is pushed until the user enables a device. */
export const DEFAULT_CATEGORIES: CategorySwitches = {
  algorithms: true,
  practice: true,
  streak: true,
  weekly: true,
  goals: true,
  announcements: true,
};

/** Kind names match the types already stored in pushNotificationLog. */
export const NOTIFICATION_KINDS = [
  "algorithm_due",
  "daily_practice_reminder",
  "streak_alert",
  "weekly_summary",
  "goal_progress",
  "admin_broadcast",
  "test",
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const KIND_LABELS: Record<NotificationKind, string> = {
  algorithm_due: "Algorithms due",
  daily_practice_reminder: "Practice reminder",
  streak_alert: "Streak alert",
  weekly_summary: "Weekly summary",
  goal_progress: "Goal progress",
  admin_broadcast: "Announcement",
  test: "Test",
};

/** Log rows may carry kinds from before this list, so labels never fail. */
export function kindLabel(kind: string): string {
  return KIND_LABELS[kind as NotificationKind] ?? kind.replace(/_/g, " ");
}

export type TimeZoneMode = "auto" | "manual";

export const DEFAULT_TIME = "19:00";
export const DEFAULT_TIME_ZONE = "UTC";

export const TITLE_MAX = 100;
export const BODY_MAX = 300;
export const URL_MAX = 500;

/** Devices that can receive push per user; the least recently used goes first. */
export const MAX_DEVICES = 10;
export const TEST_LIMIT = { count: 5, windowMs: 10 * 60_000 };
export const PUBLISH_LIMIT = { count: 10, windowMs: 24 * 60 * 60_000 };

/** Query parameter that tells the app which notification opened a page. */
export const CLICK_PARAM = "nid";

const DAY_MS = 24 * 60 * 60_000;
const INBOX_DAYS: Partial<Record<NotificationKind, number>> = {
  weekly_summary: 7,
  goal_progress: 7,
  admin_broadcast: 30,
};

/** A reminder is about its own day; news and recaps stay in the bell longer. */
export function isInInbox(kind: NotificationKind, createdAt: number, now: number): boolean {
  return now - createdAt < (INBOX_DAYS[kind] ?? 1) * DAY_MS;
}

export const AUDIENCE_GROUPS = [
  "everyone",
  "trainer",
  "coach",
  "challenges",
  "active",
  "inactive",
] as const;
export type AudienceGroup = (typeof AUDIENCE_GROUPS)[number];
/** People an admin can pick by hand; more than this is a group. */
export const MAX_PEOPLE = 100;

export const AUDIENCE_LABELS: Record<AudienceGroup, { label: string; description: string }> = {
  everyone: { label: "Everyone", description: "Every CubeDev account." },
  trainer: {
    label: "Algorithm Trainer users",
    description: "Started at least one algorithm.",
  },
  coach: { label: "Coach users", description: "Set up a coach profile." },
  challenges: { label: "Challenge Room users", description: "Joined at least one challenge room." },
  active: { label: "Active users", description: "Signed in during the last 30 days." },
  inactive: { label: "Inactive users", description: "No sign-in for 30 days or more." },
};

/** What "active" means. Sessions last a week, so regular users sign in well within it. */
export const ACTIVE_WINDOW_MS = 30 * DAY_MS;

export type BroadcastStatus = "draft" | "scheduled" | "sending" | "sent" | "cancelled";

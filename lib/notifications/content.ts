/**
 * All the words in automated notifications, and how several reminders become
 * one message.
 */

import { practiceHref } from "../algorithms/practice-url";
import type { NotificationKind } from "./types";

export const PRACTICE_URL = practiceHref({ mode: "due" });
const PROGRESS_URL = "/cube-lab/coach?tab=progress";

export type ReminderKind = Exclude<NotificationKind, "admin_broadcast" | "test">;

/** One thing worth telling the user now. */
export interface Reminder {
  kind: ReminderKind;
  title: string;
  body: string;
  /** How it reads when another reminder leads. */
  line: string;
  url: string;
  /** Label of the notification's button. */
  action: string;
}

export interface Message {
  kind: ReminderKind;
  title: string;
  body: string;
  url: string;
  action: string;
}

/** The first of these that applies leads the message. */
const LEAD_ORDER: ReminderKind[] = [
  "weekly_summary",
  "goal_progress",
  "streak_alert",
  "daily_practice_reminder",
  "algorithm_due",
];
const MAX_EXTRA_LINES = 2;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const seconds = (ms: number) => (ms / 1000).toFixed(1);

export function algorithmsDue(count: number): Reminder {
  return {
    kind: "algorithm_due",
    title: `${plural(count, "algorithm")} due for review`,
    body: "A quick review now keeps them in your memory.",
    line: `${plural(count, "algorithm")} ${count === 1 ? "is" : "are"} due for review.`,
    url: PRACTICE_URL,
    action: "Review now",
  };
}

export function practiceReminder(hasCoachProfile: boolean): Reminder {
  return {
    kind: "daily_practice_reminder",
    title: "Time to practice",
    body: "Today's session is waiting.",
    line: "Today's session is waiting.",
    url: hasCoachProfile ? "/cube-lab/coach" : "/cube-lab/timer",
    action: "Practice now",
  };
}

export function streakAlert(days: number): Reminder {
  return {
    kind: "streak_alert",
    title: `Keep your ${days}-day streak`,
    body: "Log today's practice in Coach before midnight to keep it going.",
    line: `Log today's practice to keep your ${days}-day streak.`,
    url: "/cube-lab/coach",
    action: "Log practice",
  };
}

export function goalProgress(percent: number, goal: string): Reminder {
  const line = `You're ${percent}% of the way to your ${goal} goal.`;
  return {
    kind: "goal_progress",
    title: "Goal progress",
    body: line,
    line,
    url: PROGRESS_URL,
    action: "See progress",
  };
}

export interface WeeklyStats {
  practiceHours: number;
  solves: number;
  average: number | null;
  previousAverage: number | null;
  stdDev: number | null;
  slowsAfterTen: boolean;
}

/** Standard deviation, relative to the average, that counts as inconsistent. */
const INCONSISTENT_RATIO = 0.15;

export function weeklySummary(stats: WeeklyStats): Reminder {
  const hints: string[] = [];
  const { average, previousAverage, stdDev } = stats;
  if (average !== null && previousAverage !== null && average !== previousAverage) {
    hints.push(
      `Your average ${average < previousAverage ? "dropped" : "rose"} from ${seconds(previousAverage)}s to ${seconds(average)}s.`,
    );
  }
  if (stats.slowsAfterTen) {
    hints.push("You slow down after 10 solves, so take short breaks between sets.");
  }
  if (average && stdDev !== null && stdDev / average >= INCONSISTENT_RATIO) {
    hints.push(`Your times varied a lot (std dev ${seconds(stdDev)}s).`);
  }
  const totals = `${stats.practiceHours.toFixed(1)}h of practice and ${plural(stats.solves, "solve")} this week.`;
  return {
    kind: "weekly_summary",
    title: "Your week in cubing",
    body: [totals, ...hints.slice(0, 2)].join(" "),
    line: totals,
    url: PROGRESS_URL,
    action: "See progress",
  };
}

/** Joins the reminders that apply into one message, or null for none. */
export function composeMessage(reminders: Reminder[]): Message | null {
  // A streak alert already asks for today's practice.
  const relevant = reminders.some((r) => r.kind === "streak_alert")
    ? reminders.filter((r) => r.kind !== "daily_practice_reminder")
    : reminders;
  const [lead, ...rest] = [...relevant].sort(
    (a, b) => LEAD_ORDER.indexOf(a.kind) - LEAD_ORDER.indexOf(b.kind),
  );
  if (!lead) return null;

  // "Time to practice" opens the reviews when some are due.
  const target =
    (lead.kind === "daily_practice_reminder" &&
      rest.find((r) => r.kind === "algorithm_due")) ||
    lead;
  return {
    kind: lead.kind,
    title: lead.title,
    body: [lead.body, ...rest.slice(0, MAX_EXTRA_LINES).map((r) => r.line)].join(" "),
    url: target.url,
    action: target.action,
  };
}

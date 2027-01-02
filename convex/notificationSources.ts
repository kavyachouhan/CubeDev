import type { Doc } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { getDailyStats, loadSettings, loadTracked } from "./trainerModel";
import { computeStreak, DAY_MS, type TrainerDay } from "../lib/algorithms/day";
import { selectDue } from "../lib/algorithms/queue";
import { isDnfSolve } from "../lib/cubing/penalty";
import {
  algorithmsDue,
  goalProgress,
  practiceReminder,
  streakAlert,
  weeklySummary,
  type Reminder,
  type ReminderKind,
} from "../lib/notifications/content";
import { dayKeyAt, weekdayOf, type Slot } from "../lib/notifications/schedule";
import type { NotificationCategory } from "../lib/notifications/types";

/*
 * What can go into an automated notification. To notify about something new,
 * add a source here (and its kind and category in lib/notifications/types.ts);
 * timing, duplicates, delivery and settings are handled for it.
 */

export interface SourceContext {
  ctx: MutationCtx;
  user: Doc<"users">;
  preferences: Doc<"notificationPreferences">;
  now: number;
  /** The user's local day. */
  day: TrainerDay;
}

export interface NotificationSource {
  kind: ReminderKind;
  category: NotificationCategory;
  slot: Slot;
  /** The reminder, or null when there is nothing to say right now. */
  evaluate: (source: SourceContext) => Promise<Reminder | null>;
}

const GOAL_TIMES: Record<string, number> = {
  "sub-60": 60000,
  "sub-45": 45000,
  "sub-30": 30000,
  "sub-20": 20000,
  "sub-15": 15000,
  "sub-12": 12000,
  "sub-10": 10000,
  "sub-8": 8000,
};
const DEFAULT_GOAL_TIME = 20000;
const MILESTONE_STEP = 10;

/** A one-day streak is just having practiced yesterday. */
const MIN_STREAK = 2;
const STREAK_LOOKBACK_DAYS = 60;
const MAX_JOURNAL_ENTRIES = 200;

const SUNDAY = 0;
const MAX_WEEK_SOLVES = 500;
/** Solves that count as fresh, and how many more make the rest of a session comparable. */
const FRESH_SOLVES = 10;
const MIN_LATER_SOLVES = 4;
const SLOWDOWN_MS = 500;

async function coachProfile({ ctx, user }: SourceContext) {
  return await ctx.db
    .query("coachProfiles")
    .withIndex("by_user", (q) => q.eq("userId", user._id))
    .first();
}

async function journalSince({ ctx, user, day }: SourceContext, since: number) {
  return await ctx.db
    .query("coachJournalEntries")
    .withIndex("by_user_date", (q) =>
      q.eq("userId", user._id).gte("entryDate", since).lt("entryDate", day.end),
    )
    .order("desc")
    .take(MAX_JOURNAL_ENTRIES);
}

/** Any practice counts: solves, challenge and competition rounds, the trainer or the journal. */
async function practicedToday(source: SourceContext): Promise<boolean> {
  const { ctx, user, day } = source;
  const stats = await getDailyStats(ctx, user._id, day.key);
  if (stats && stats.reviews + stats.newLearned > 0) return true;

  // Rows arrive when they are made or soon after, so creation time finds the
  // candidates; an import adds old solves, which their own date rules out.
  const solves = await ctx.db
    .query("solves")
    .withIndex("by_user", (q) => q.eq("userId", user._id).gte("_creationTime", day.start))
    .order("desc")
    .take(50);
  if (solves.some((s) => s.solveDate >= day.start)) return true;

  const [roomSolve, round, drill, journal] = await Promise.all([
    ctx.db
      .query("roomSolves")
      .withIndex("by_user", (q) => q.eq("userId", user._id).gte("_creationTime", day.start))
      .first(),
    ctx.db
      .query("competitionSimulationResults")
      .withIndex("by_user", (q) => q.eq("userId", user._id).gte("_creationTime", day.start))
      .first(),
    ctx.db
      .query("algorithmPracticeSessions")
      .withIndex("by_user_date", (q) => q.eq("userId", user._id).gte("createdAt", day.start))
      .first(),
    journalSince(source, day.start),
  ]);
  return Boolean(roomSolve ?? round ?? drill) || journal.length > 0;
}

/** The same count the trainer shows, after today's limit. */
async function dueAlgorithms({ ctx, user, day }: SourceContext): Promise<number> {
  const [tracked, settings, today] = await Promise.all([
    loadTracked(ctx, user._id),
    loadSettings(ctx, user._id),
    getDailyStats(ctx, user._id, day.key),
  ]);
  const left = Math.max(0, settings.reviewsPerDay - (today?.limitedReviews ?? 0));
  return selectDue(tracked, day, left).length;
}

const entryAverage = (entry: Doc<"coachJournalEntries">) =>
  entry.customAverage || entry.sessionAverage || null;

const mean = (values: number[]) =>
  values.length > 0 ? values.reduce((sum, v) => sum + v, 0) / values.length : null;

function averagesOf(entries: Doc<"coachJournalEntries">[]): number[] {
  return entries.flatMap((entry) => entryAverage(entry) ?? []);
}

/** Whether 3x3 times get slower once a session passes ten solves. */
async function slowsAfterTen({ ctx, user, now }: SourceContext): Promise<boolean> {
  const solves = await ctx.db
    .query("solves")
    .withIndex("by_user", (q) =>
      q.eq("userId", user._id).gte("_creationTime", now - 7 * DAY_MS),
    )
    .order("desc")
    .take(MAX_WEEK_SOLVES);

  const sessions = new Map<string, Doc<"solves">[]>();
  for (const solve of solves) {
    if (solve.event !== "333" || !Number.isFinite(solve.finalTime) || isDnfSolve(solve)) continue;
    sessions.set(solve.sessionId, [...(sessions.get(solve.sessionId) ?? []), solve]);
  }

  const slowdowns: number[] = [];
  for (const session of sessions.values()) {
    if (session.length < FRESH_SOLVES + MIN_LATER_SOLVES) continue;
    const times = session.sort((a, b) => a.solveDate - b.solveDate).map((s) => s.finalTime);
    const fresh = mean(times.slice(0, FRESH_SOLVES));
    const later = mean(times.slice(FRESH_SOLVES));
    if (fresh !== null && later !== null) slowdowns.push(later - fresh);
  }
  return slowdowns.length >= 2 && (mean(slowdowns) ?? 0) >= SLOWDOWN_MS;
}

async function evaluateWeekly(source: SourceContext): Promise<Reminder | null> {
  const { now, day } = source;
  if (weekdayOf(day.key) !== SUNDAY) return null;

  const entries = await journalSince(source, now - 14 * DAY_MS);
  const weekAgo = now - 7 * DAY_MS;
  const week = entries.filter((e) => e.entryDate >= weekAgo);
  const solves = week.reduce((sum, e) => sum + (e.customSolveCount || e.solveCount || 0), 0);
  const minutes = week.reduce((sum, e) => sum + (e.practiceMinutes ?? 0), 0);
  // Nothing logged means nothing to sum up.
  if (solves === 0 && minutes === 0) return null;

  const averages = averagesOf(week);
  const average = mean(averages);
  const stdDev =
    average !== null && averages.length >= 2
      ? Math.sqrt(mean(averages.map((a) => (a - average) ** 2)) ?? 0)
      : null;
  return weeklySummary({
    practiceHours: minutes / 60,
    solves,
    average,
    previousAverage: mean(averagesOf(entries.filter((e) => e.entryDate < weekAgo))),
    stdDev,
    slowsAfterTen: await slowsAfterTen(source),
  });
}

async function evaluateGoal(source: SourceContext): Promise<Reminder | null> {
  const { ctx, now, preferences } = source;
  const profile = await coachProfile(source);
  if (!profile) return null;

  const target = profile.customGoalTime || GOAL_TIMES[profile.goalType] || DEFAULT_GOAL_TIME;
  const start = profile.currentAverage || target * 1.5;
  if (start <= target) return null;

  const current = mean(averagesOf(await journalSince(source, now - 30 * DAY_MS))) ?? start;
  // Reaching the goal is celebrated in Coach itself.
  if (current <= target) return null;
  const percent = Math.max(0, ((start - current) / (start - target)) * 100);
  const milestone = Math.floor(percent / MILESTONE_STEP) * MILESTONE_STEP;

  const key = [profile.goalType, profile.customGoalTime ?? "", start].join(":");
  const seen = preferences.goalMilestone?.key === key ? preferences.goalMilestone.percent : null;
  if (seen !== null && milestone <= seen) return null;
  await ctx.db.patch(preferences._id, { goalMilestone: { key, percent: milestone } });
  // The first look at a goal only records where it stands.
  if (seen === null) return null;
  return goalProgress(milestone, profile.goalType.replace("-", " "));
}

export const NOTIFICATION_SOURCES: NotificationSource[] = [
  {
    kind: "weekly_summary",
    category: "weekly",
    slot: "daily",
    evaluate: evaluateWeekly,
  },
  {
    kind: "goal_progress",
    category: "goals",
    slot: "daily",
    evaluate: evaluateGoal,
  },
  {
    kind: "streak_alert",
    category: "streak",
    slot: "streak",
    // Coach counts streaks in journal days, so the journal is what saves one.
    evaluate: async (source) => {
      const entries = await journalSince(
        source,
        source.day.start - STREAK_LOOKBACK_DAYS * DAY_MS,
      );
      const keys = entries.map((e) => dayKeyAt(e.entryDate, source.preferences.timeZone));
      const streak = computeStreak(keys, source.day.key);
      return streak.activeToday || streak.current < MIN_STREAK
        ? null
        : streakAlert(streak.current);
    },
  },
  {
    kind: "daily_practice_reminder",
    category: "practice",
    slot: "daily",
    evaluate: async (source) =>
      (await practicedToday(source))
        ? null
        : practiceReminder((await coachProfile(source)) !== null),
  },
  {
    kind: "algorithm_due",
    category: "algorithms",
    slot: "daily",
    evaluate: async (source) => {
      const count = await dueAlgorithms(source);
      return count > 0 ? algorithmsDue(count) : null;
    },
  },
];

import { DAY_MS, localDay, type TrainerDay } from "./day";

/** "today", "tomorrow", "Friday", "Dec 24": when a review falls, in the user's calendar. */
export function formatDue(dueAt: number, day: TrainerDay): string {
  if (dueAt < day.end) return "today";
  const date = new Date(dueAt);
  const days = Math.round((localDay(date).start - day.start) / DAY_MS);
  if (days === 1) return "tomorrow";
  if (days < 7) return date.toLocaleDateString(undefined, { weekday: "long" });
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Grade-button caption for the interval it would set. */
export function formatInterval(preview: { days: number; scheduled: boolean }): string {
  if (!preview.scheduled) return "No change";
  if (preview.days === 0) return "This session";
  return preview.days === 1 ? "Tomorrow" : `${preview.days} days`;
}

/** "1 in 54": how often a case comes up, from its probability. */
export function formatOdds(probability: number): string {
  return `1 in ${Math.round(1 / probability)}`;
}

export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)}s`;
}

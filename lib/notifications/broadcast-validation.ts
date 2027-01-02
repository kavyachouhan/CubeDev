import { isSafeReturnPath } from "../safe-return-path";
import { BODY_MAX, TITLE_MAX, URL_MAX } from "./types";

/*
 * One validator for both sides: the admin editor uses it for inline errors,
 * the server uses it as the authority before writing.
 */

export interface BroadcastContent {
  title: string;
  body: string;
  /** In-app path to open; empty opens the app. */
  url?: string;
}

export type BroadcastErrors = Partial<Record<keyof BroadcastContent | "scheduledAt", string>>;

const MAX_SCHEDULE_AHEAD_MS = 365 * 24 * 60 * 60_000;
// Control characters have no place in a one-line title or a link.
const CONTROL = /[\u0000-\u001f\u007f]/;

export function cleanContent(content: BroadcastContent): BroadcastContent {
  return {
    title: content.title.trim(),
    body: content.body.trim(),
    url: content.url?.trim() || undefined,
  };
}

export function validateContent(content: BroadcastContent): BroadcastErrors {
  const { title, body, url } = cleanContent(content);
  const errors: BroadcastErrors = {};
  if (!title) errors.title = "Add a title";
  else if (title.length > TITLE_MAX) errors.title = `At most ${TITLE_MAX} characters`;
  else if (CONTROL.test(title)) errors.title = "Keep the title on one line";

  if (!body) errors.body = "Add a message";
  else if (body.length > BODY_MAX) errors.body = `At most ${BODY_MAX} characters`;

  if (url) {
    if (url.length > URL_MAX) errors.url = `At most ${URL_MAX} characters`;
    else if (CONTROL.test(url) || !isSafeReturnPath(url)) {
      errors.url = "Use a page on CubeDev, such as /cube-lab/timer";
    }
  }
  return errors;
}

/** An error for a delivery time, or null. */
export function validateScheduledAt(at: number, now: number): string | null {
  if (!Number.isFinite(at)) return "Pick a date and time";
  if (at <= now) return "Pick a time in the future";
  if (at > now + MAX_SCHEDULE_AHEAD_MS) return "Pick a date within a year";
  return null;
}

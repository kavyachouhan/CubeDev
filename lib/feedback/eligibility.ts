import { getFormLifecycle } from "./lifecycle";
import { isRouteTargeted } from "./routes";
import {
  DAY_MS,
  resolvePlacements,
  type FeedbackPlacement,
  type Audience,
  type FormDisplay,
  type FormSchedule,
  type FormStatus,
  type FormTargeting,
  type PromptState,
} from "./types";

/*
 * Decides which (if any) form to offer. Pure, so the whole policy is unit
 * tested without a browser. Global limits apply across *all* forms so users
 * never see a stream of different surveys.
 */

/** At most one automatic prompt per browser session. */
export const SESSION_PROMPT_LIMIT = 1;
/** Minimum days between automatic prompts of any form. */
export const GLOBAL_PROMPT_GAP_DAYS = 3;

export interface EligibleForm {
  _id: string;
  status?: FormStatus;
  priority: number;
  updatedAt: number;
  targeting: FormTargeting;
  schedule: FormSchedule;
  display: FormDisplay;
}

export interface AudienceContext {
  pathname: string;
  isSignedIn: boolean;
  now: number;
  stateByForm: Record<string, PromptState | undefined>;
}

export interface PromptContext extends AudienceContext {
  /** Last automatic prompt of any form (ms). */
  lastPromptAt?: number;
  /** Number of automatic prompts already shown this browser session. */
  sessionPromptCount: number;
  /** Seconds of engaged use this session. */
  engagedSeconds: number;
  /** Page views this session. */
  pageViews: number;
}

export function audienceMatches(audience: Audience, isSignedIn: boolean): boolean {
  if (audience === "all") return true;
  return audience === "signed_in" ? isSignedIn : !isSignedIn;
}

/** Shared gates: live, right audience, right route. */
function isTargeted(form: EligibleForm, ctx: AudienceContext): boolean {
  const lifecycle = getFormLifecycle(
    { status: form.status ?? "active", schedule: form.schedule },
    ctx.now,
  );
  return (
    lifecycle === "active" &&
    audienceMatches(form.targeting.audience, ctx.isSignedIn) &&
    isRouteTargeted(form.targeting, ctx.pathname)
  );
}

/** True when a previous submission still blocks this form. */
export function isBlockedBySubmission(
  display: FormDisplay,
  state: PromptState | undefined,
  now: number,
): boolean {
  if (!state?.submittedAt) return false;
  if (display.afterSubmit === "never_again") return true;
  return now - state.submittedAt < display.resubmitCooldownDays * DAY_MS;
}

function isBlockedByDismissal(
  display: FormDisplay,
  state: PromptState | undefined,
  now: number,
): boolean {
  if (!state) return false;
  if (state.dismissCount >= display.maxDismissals) return true;
  return (
    state.lastDismissedAt !== undefined &&
    now - state.lastDismissedAt < display.dismissCooldownDays * DAY_MS
  );
}

function byPriority<T extends EligibleForm>(a: T, b: T): number {
  return b.priority - a.priority || a.updatedAt - b.updatedAt;
}

/** The single form to auto-prompt right now, or null. */
export function selectPromptForm<T extends EligibleForm>(
  forms: T[],
  ctx: PromptContext,
): T | null {
  if (ctx.sessionPromptCount >= SESSION_PROMPT_LIMIT) return null;
  if (
    ctx.lastPromptAt !== undefined &&
    ctx.now - ctx.lastPromptAt < GLOBAL_PROMPT_GAP_DAYS * DAY_MS
  ) {
    return null;
  }

  const candidates = forms
    .filter((form) => form.display.mode !== "passive")
    .filter((form) => isTargeted(form, ctx))
    .filter((form) => {
      const state = ctx.stateByForm[form._id];
      return (
        !isBlockedBySubmission(form.display, state, ctx.now) &&
        !isBlockedByDismissal(form.display, state, ctx.now)
      );
    })
    .sort(byPriority);

  // Only the top candidate is considered: a lower-priority form must not
  // jump the queue just because its delay is shorter.
  const top = candidates[0];
  if (!top) return null;
  if (ctx.engagedSeconds < top.display.delaySeconds) return null;
  if (ctx.pageViews < top.display.minPageViews) return null;
  return top;
}

/**
 * The form behind a "Send feedback" entry point on this route, or null.
 * With `placement`, only forms that opted into that spot qualify.
 */
export function selectPassiveForm<T extends EligibleForm>(
  forms: T[],
  ctx: AudienceContext,
  placement?: FeedbackPlacement,
): T | null {
  return (
    forms
      .filter((form) => form.display.mode !== "prompt")
      .filter((form) => !placement || resolvePlacements(form.display)[placement])
      .filter((form) => isTargeted(form, ctx))
      .filter(
        (form) =>
          !isBlockedBySubmission(form.display, ctx.stateByForm[form._id], ctx.now),
      )
      .sort(byPriority)[0] ?? null
  );
}

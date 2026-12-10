import type { PromptState } from "./types";

/*
 * Browser persistence for the feedback prompt.
 *
 * localStorage (durable):  per-form prompt state for signed-out users and the
 *                          time of the last automatic prompt of any form.
 * sessionStorage (tab):    engaged seconds, page views and prompts shown this
 *                          session, so navigation never restarts the delay.
 *
 * Every access is guarded: storage can be unavailable (private mode, blocked
 * site data) and the prompt must then simply stay quiet rather than throw.
 */

export const LOCAL_KEY = "cubedev-feedback:v2";
export const SESSION_KEY = "cubedev-feedback-session";
const LEGACY_PREFIX = "cubedev-feedback-prompt-";

export interface LocalFeedbackState {
  /** Keyed by form id. */
  forms: Record<string, PromptState>;
  lastPromptAt?: number;
  /** Legacy (pre-platform) state keyed by survey slug, applied once forms load. */
  legacyBySlug?: Record<string, PromptState>;
}

export interface SessionFeedbackState {
  engagedSeconds: number;
  pageViews: number;
  promptCount: number;
}

function safeGet(storage: () => Storage, key: string): string | null {
  try {
    return storage().getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage: () => Storage, key: string, value: string) {
  try {
    storage().setItem(key, value);
  } catch {
    /* storage unavailable: keep in-memory behaviour only */
  }
}

const local = () => window.localStorage;
const session = () => window.sessionStorage;

/** Reads pre-platform keys (cubedev-feedback-prompt-<type>) and removes them. */
function takeLegacyState(): { bySlug: Record<string, PromptState>; lastPromptAt?: number } {
  const bySlug: Record<string, PromptState> = {};
  let lastPromptAt: number | undefined;
  try {
    const keys: string[] = [];
    for (let i = 0; i < local().length; i++) {
      const key = local().key(i);
      if (key?.startsWith(LEGACY_PREFIX)) keys.push(key);
    }
    for (const key of keys) {
      const raw = safeGet(local, key);
      local().removeItem(key);
      if (!raw) continue;
      const data = JSON.parse(raw) as { dismissedAt?: number; submittedAt?: number };
      const slug = key.slice(LEGACY_PREFIX.length);
      bySlug[slug] = {
        dismissCount: data.submittedAt ? 0 : data.dismissedAt ? 1 : 0,
        lastDismissedAt: data.submittedAt ? undefined : data.dismissedAt,
        submittedAt: data.submittedAt,
      };
      const at = Math.max(data.dismissedAt ?? 0, data.submittedAt ?? 0);
      if (at) lastPromptAt = Math.max(lastPromptAt ?? 0, at);
    }
  } catch {
    /* ignore malformed legacy data */
  }
  return { bySlug, lastPromptAt };
}

export function readLocalState(): LocalFeedbackState {
  let state: LocalFeedbackState = { forms: {} };
  const raw = safeGet(local, LOCAL_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as LocalFeedbackState;
      if (parsed && typeof parsed === "object" && parsed.forms) state = parsed;
    } catch {
      /* corrupted: start fresh */
    }
  }
  const legacy = typeof window === "undefined" ? null : takeLegacyState();
  if (legacy && Object.keys(legacy.bySlug).length > 0) {
    state = {
      ...state,
      legacyBySlug: { ...state.legacyBySlug, ...legacy.bySlug },
      lastPromptAt: Math.max(state.lastPromptAt ?? 0, legacy.lastPromptAt ?? 0) || undefined,
    };
    writeLocalState(state);
  }
  return state;
}

export function writeLocalState(state: LocalFeedbackState) {
  safeSet(local, LOCAL_KEY, JSON.stringify(state));
}

/**
 * Moves legacy per-slug state onto form ids once the forms are known.
 * Returns the same object when nothing changed.
 */
export function applyLegacyState(
  state: LocalFeedbackState,
  forms: { _id: string; slug: string }[],
): LocalFeedbackState {
  if (!state.legacyBySlug) return state;
  const remaining = { ...state.legacyBySlug };
  const nextForms = { ...state.forms };
  let changed = false;
  for (const form of forms) {
    const legacy = remaining[form.slug];
    if (!legacy) continue;
    if (!nextForms[form._id]) nextForms[form._id] = legacy;
    delete remaining[form.slug];
    changed = true;
  }
  if (!changed) return state;
  return {
    ...state,
    forms: nextForms,
    legacyBySlug: Object.keys(remaining).length ? remaining : undefined,
  };
}

export function readSessionState(): SessionFeedbackState {
  const raw = safeGet(session, SESSION_KEY);
  const fallback = { engagedSeconds: 0, pageViews: 0, promptCount: 0 };
  if (!raw) return fallback;
  try {
    return { ...fallback, ...(JSON.parse(raw) as Partial<SessionFeedbackState>) };
  } catch {
    return fallback;
  }
}

export function writeSessionState(state: SessionFeedbackState) {
  safeSet(session, SESSION_KEY, JSON.stringify(state));
}

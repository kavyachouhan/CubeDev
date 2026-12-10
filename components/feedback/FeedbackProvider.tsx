"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useUser } from "@/components/UserProvider";
import { hasOpenLayer } from "@/components/ui/overlay";
import { isUserBusy, markInteraction, subscribeActivity, hasActiveActivity } from "@/lib/activity";
import { selectPassiveForm, selectPromptForm } from "@/lib/feedback/eligibility";
import { isRouteTargeted } from "@/lib/feedback/routes";
import {
  applyLegacyState,
  readLocalState,
  readSessionState,
  writeLocalState,
  writeSessionState,
  type LocalFeedbackState,
  type SessionFeedbackState,
} from "@/lib/feedback/storage";
import {
  PLACEMENTS,
  resolveEntryLabel,
  type FeedbackPlacement,
  type PromptState,
  type PublicFeedbackForm,
} from "@/lib/feedback/types";
import { FeedbackFormModal } from "./FeedbackFormModal";
import { FeedbackPromptCard } from "./FeedbackPromptCard";

/*
 * Orchestrates configured feedback forms:
 *  - automatic prompts (one form at a time, only when the user is idle,
 *    never on excluded routes, respecting per-form and global frequency
 *    limits), and
 *  - passive "Send feedback" entry points via `useFeedback()`.
 * All policy lives in lib/feedback/eligibility.ts; this file only gathers
 * context and persists outcomes.
 */

/** Engaged time is counted in steps of this size while the tab is visible. */
const ENGAGE_TICK_MS = 5_000;
/** How often to re-check whether a prompt may be shown. */
const EVALUATE_MS = 15_000;
/** Let a newly loaded page settle before considering a prompt. */
const ROUTE_SETTLE_MS = 3_000;

export interface FeedbackEntry {
  form: PublicFeedbackForm;
  /** Link text configured by the admin. */
  label: string;
}

interface FeedbackContextValue {
  /** Open a form by slug, or the first on-request form for this route. */
  openFeedback: (slug?: string) => void;
  /** The form (and link text) to offer at a placement on this route, if any. */
  entryFor: (placement: FeedbackPlacement) => FeedbackEntry | null;
}

const FeedbackContext = createContext<FeedbackContextValue>({
  openFeedback: () => {},
  entryFor: () => null,
});

export function useFeedback() {
  return useContext(FeedbackContext);
}

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  const { user } = useUser();
  const isSignedIn = !!user;

  const forms = useQuery(api.feedbackForms.getActiveForms);
  const serverState = useQuery(api.feedbackForms.getMyPromptState, isSignedIn ? {} : "skip");
  const recordPromptEvent = useMutation(api.feedbackForms.recordPromptEvent);

  const [local, setLocal] = useState<LocalFeedbackState | null>(null);
  const sessionRef = useRef<SessionFeedbackState | null>(null);
  const [promptFormId, setPromptFormId] = useState<string | null>(null);
  const [modalFormId, setModalFormId] = useState<string | null>(null);

  const formList = useMemo(() => forms ?? [], [forms]);

  // Load browser state after mount (storage is unavailable during SSR).
  useEffect(() => {
    setLocal(readLocalState());
    sessionRef.current = readSessionState();
  }, []);

  const updateLocal = useCallback((fn: (s: LocalFeedbackState) => LocalFeedbackState) => {
    setLocal((prev) => {
      const next = fn(prev ?? { forms: {} });
      writeLocalState(next);
      return next;
    });
  }, []);

  const updateSession = useCallback((fn: (s: SessionFeedbackState) => SessionFeedbackState) => {
    const next = fn(sessionRef.current ?? { engagedSeconds: 0, pageViews: 0, promptCount: 0 });
    sessionRef.current = next;
    writeSessionState(next);
  }, []);

  // Honour dismissals stored by the pre-platform banner.
  useEffect(() => {
    if (!local?.legacyBySlug || formList.length === 0) return;
    const next = applyLegacyState(local, formList);
    if (next !== local) {
      writeLocalState(next);
      setLocal(next);
    }
  }, [local, formList]);

  // Signed-in history lives on the server (follows the user across devices);
  // browser state covers signed-out use and the moments before sync.
  const stateByForm = useMemo<Record<string, PromptState>>(
    () => ({ ...(local?.forms ?? {}), ...(isSignedIn ? (serverState ?? {}) : {}) }),
    [local, serverState, isSignedIn],
  );

  // Page views per session.
  useEffect(() => {
    updateSession((s) => ({ ...s, pageViews: s.pageViews + 1 }));
  }, [pathname, updateSession]);

  // Engaged time: only while the tab is visible.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      updateSession((s) => ({ ...s, engagedSeconds: s.engagedSeconds + ENGAGE_TICK_MS / 1000 }));
    }, ENGAGE_TICK_MS);
    return () => window.clearInterval(id);
  }, [updateSession]);

  // Recent keyboard/pointer use means "busy": never pop up mid-action.
  useEffect(() => {
    const onInteract = () => markInteraction();
    window.addEventListener("keydown", onInteract, true);
    window.addEventListener("pointerdown", onInteract, true);
    return () => {
      window.removeEventListener("keydown", onInteract, true);
      window.removeEventListener("pointerdown", onInteract, true);
    };
  }, []);

  const promptForm = formList.find((f) => f._id === promptFormId) ?? null;
  const modalForm = formList.find((f) => f._id === modalFormId) ?? null;

  const evaluate = useCallback(() => {
    if (!local || forms === undefined || promptFormId || modalFormId) return;
    if (isSignedIn && serverState === undefined) return; // wait for history
    if (isUserBusy({ activeElement: document.activeElement, overlayOpen: hasOpenLayer() })) return;
    const session = sessionRef.current;
    if (!session) return;
    const now = Date.now();
    const form = selectPromptForm(formList, {
      pathname: window.location.pathname,
      isSignedIn,
      now,
      stateByForm,
      lastPromptAt: local.lastPromptAt,
      sessionPromptCount: session.promptCount,
      engagedSeconds: session.engagedSeconds,
      pageViews: session.pageViews,
    });
    if (!form) return;

    setPromptFormId(form._id);
    updateSession((s) => ({ ...s, promptCount: s.promptCount + 1 }));
    updateLocal((s) => ({
      ...s,
      lastPromptAt: now,
      forms: { ...s.forms, [form._id]: { ...(s.forms[form._id] ?? { dismissCount: 0 }), lastShownAt: now } },
    }));
    if (isSignedIn) {
      void recordPromptEvent({ formId: form._id as Id<"feedbackForms">, event: "shown" }).catch(() => {});
    }
  }, [local, forms, formList, promptFormId, modalFormId, isSignedIn, serverState, stateByForm, updateLocal, updateSession, recordPromptEvent]);

  // Re-check periodically and shortly after each navigation.
  const evaluateRef = useRef(evaluate);
  useEffect(() => {
    evaluateRef.current = evaluate;
  }, [evaluate]);
  useEffect(() => {
    const id = window.setInterval(() => evaluateRef.current(), EVALUATE_MS);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    const id = window.setTimeout(() => evaluateRef.current(), ROUTE_SETTLE_MS);
    return () => window.clearTimeout(id);
  }, [pathname]);

  // Withdraw (without counting a dismissal) when the route stops matching
  // or a focused activity such as a solve starts.
  useEffect(() => {
    if (promptForm && !isRouteTargeted(promptForm.targeting, pathname)) setPromptFormId(null);
  }, [pathname, promptForm]);
  useEffect(
    () =>
      subscribeActivity(() => {
        if (hasActiveActivity()) setPromptFormId(null);
      }),
    [],
  );
  // A form deactivated by an admin disappears from the live query.
  useEffect(() => {
    if (promptFormId && forms && !promptForm) setPromptFormId(null);
  }, [promptFormId, forms, promptForm]);

  const dismissPrompt = useCallback(() => {
    if (!promptFormId) return;
    const now = Date.now();
    updateLocal((s) => {
      const prev = s.forms[promptFormId] ?? { dismissCount: 0 };
      return {
        ...s,
        forms: { ...s.forms, [promptFormId]: { ...prev, dismissCount: prev.dismissCount + 1, lastDismissedAt: now } },
      };
    });
    if (isSignedIn) {
      void recordPromptEvent({ formId: promptFormId as Id<"feedbackForms">, event: "dismissed" }).catch(() => {});
    }
    setPromptFormId(null);
  }, [promptFormId, isSignedIn, updateLocal, recordPromptEvent]);

  const acceptPrompt = useCallback(() => {
    setModalFormId(promptFormId);
    setPromptFormId(null);
  }, [promptFormId]);

  const handleSubmitted = useCallback(
    (formId: string) => {
      const now = Date.now();
      updateLocal((s) => ({
        ...s,
        forms: { ...s.forms, [formId]: { ...(s.forms[formId] ?? { dismissCount: 0 }), submittedAt: now } },
      }));
    },
    [updateLocal],
  );

  const entries = useMemo(() => {
    const ctx = { pathname, isSignedIn, now: Date.now(), stateByForm };
    const toEntry = (form: PublicFeedbackForm | null): FeedbackEntry | null =>
      form ? { form, label: resolveEntryLabel(form.display) } : null;
    return {
      any: selectPassiveForm(formList, ctx),
      ...(Object.fromEntries(
        PLACEMENTS.map((p) => [p, toEntry(selectPassiveForm(formList, ctx, p))]),
      ) as Record<FeedbackPlacement, FeedbackEntry | null>),
    };
  }, [formList, pathname, isSignedIn, stateByForm]);

  const entryFor = useCallback((placement: FeedbackPlacement) => entries[placement], [entries]);

  const openFeedback = useCallback(
    (slug?: string) => {
      const target = slug ? formList.find((f) => f.slug === slug) : entries.any;
      if (!target) return;
      setPromptFormId(null);
      setModalFormId(target._id);
    },
    [formList, entries],
  );

  const value = useMemo(() => ({ openFeedback, entryFor }), [openFeedback, entryFor]);

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      {promptForm && (
        <FeedbackPromptCard
          title={promptForm.title}
          description={promptForm.description}
          onAccept={acceptPrompt}
          onDismiss={dismissPrompt}
        />
      )}
      <FeedbackFormModal
        form={modalForm}
        open={!!modalForm}
        onClose={() => setModalFormId(null)}
        onSubmitted={handleSubmitted}
      />
    </FeedbackContext.Provider>
  );
}

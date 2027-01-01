"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { useToast } from "@/components/ui";
import { localDay } from "@/lib/algorithms/day";
import type { PracticeMode } from "@/lib/algorithms/queue";
import { advanceSession, buildSession, type SessionCard } from "@/lib/algorithms/session";
import {
  applyReview,
  isDue,
  startLearningState,
  type MemoryState,
  type Rating,
} from "@/lib/algorithms/srs";
import { logger } from "@/lib/logger";
import { useOfflineSync } from "@/components/offline/OfflineSyncProvider";

export type PracticeQueue = NonNullable<
  FunctionReturnType<typeof api.trainerViews.getPracticeQueue>
>;
export type PracticeItem = PracticeQueue["items"][number];

interface Answer {
  key: string;
  rating: Rating;
  /** Null when the answer was shown before the case was drawn. */
  recallMs: number | null;
}

interface SessionState {
  queue: SessionCard[];
  memory: Record<string, MemoryState | null>;
  answers: Answer[];
}

function newReviewId(): string {
  // randomUUID only exists in secure contexts; a phone on the dev server isn't one.
  return (
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  );
}

/**
 * Runs one practice session. Answers move on immediately using the same
 * scheduler as the server. Each is stored on this device first (the offline
 * outbox, lib/offline) and synced in order, so practice works offline and a
 * closed tab loses nothing. Without offline storage, answers go straight to
 * the server as before.
 */
export function usePracticeSession(items: PracticeItem[], mode: PracticeMode) {
  const toast = useToast();
  const outbox = useOfflineSync();
  const outboxRef = useRef(outbox);
  outboxRef.current = outbox;
  const startLearning = useMutation(api.trainer.startLearning);
  const recordReview = useMutation(api.trainer.recordReview);
  const undoReview = useMutation(api.trainer.undoReview);
  const recordSession = useMutation(api.trainer.recordSession);

  const [session, setSession] = useState<SessionState>(() => ({
    queue: buildSession(items.map((item) => ({ key: item.key, isNew: item.state === null }))),
    memory: Object.fromEntries(items.map((item) => [item.key, item.state])),
    answers: [],
  }));
  const [history, setHistory] = useState<Array<{ reviewId: string; before: SessionState }>>([]);
  const [pending, setPending] = useState(0);
  const [failedNames, setFailedNames] = useState<string[]>([]);
  const startedAt = useRef(Date.now());
  const summaryRecorded = useRef(false);

  const card = session.queue[0] ?? null;
  const item = card ? (items.find((i) => i.key === card.key) ?? null) : null;

  const save = useCallback(async (name: string, action: () => Promise<unknown>) => {
    setPending((n) => n + 1);
    try {
      await action();
    } catch (error) {
      logger.error("algorithm_trainer.save_failed", { error: String(error) });
      setFailedNames((names) => (names.includes(name) ? names : [...names, name]));
    } finally {
      setPending((n) => n - 1);
    }
  }, []);

  /** Introduction seen: start learning it and test it shortly. */
  const finishIntro = useCallback(() => {
    if (!item || card?.phase !== "intro") return;
    const now = new Date();
    const day = localDay(now);
    void save(item.name, () =>
      outboxRef.current.ready
        ? outboxRef.current.recordTrainer({
            kind: "trainer.start",
            ref: item.ref,
            day,
            at: now.getTime(),
          })
        : startLearning({ ref: item.ref, day }),
    );
    setSession((s) => ({
      ...s,
      queue: advanceSession(s.queue, true),
      memory: { ...s.memory, [item.key]: startLearningState(now.getTime()) },
    }));
  }, [card?.phase, item, save, startLearning]);

  /** Drops the current algorithm from the session. */
  const skip = useCallback(() => {
    setSession((s) => ({ ...s, queue: advanceSession(s.queue, false) }));
  }, []);

  const answer = useCallback(
    (rating: Rating, recallMs: number | null) => {
      const memory = item ? session.memory[item.key] : null;
      if (!item || !memory || card?.phase !== "recall") return;

      const at = Date.now();
      const day = localDay(new Date(at));
      const { state } = applyReview(memory, rating, { now: at, day, seed: item.key });
      const reviewId = newReviewId();
      void save(item.name, async () => {
        if (outboxRef.current.ready) {
          await outboxRef.current.recordTrainer({
            kind: "trainer.review",
            ref: item.ref,
            rating,
            mode,
            recallMs: recallMs ?? undefined,
            clientReviewId: reviewId,
            expectedReviewCount: memory.reviewCount,
            day,
            at,
          });
          return;
        }
        const { status } = await recordReview({
          ref: item.ref,
          rating,
          mode,
          recallMs: recallMs ?? undefined,
          clientReviewId: reviewId,
          expectedReviewCount: memory.reviewCount,
          day,
        });
        if (status === "stale") {
          toast.info(`${item.name} changed in another tab, so this answer wasn't counted.`);
        }
      });
      setHistory((h) => [...h, { reviewId, before: session }]);
      setSession({
        queue: advanceSession(session.queue, isDue(state, day)),
        memory: { ...session.memory, [item.key]: state },
        answers: [...session.answers, { key: item.key, rating, recallMs }],
      });
    },
    [card?.phase, item, mode, recordReview, save, session, toast],
  );

  const undo = useCallback(async () => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    setSession(last.before);
    try {
      if (outboxRef.current.ready) await outboxRef.current.recordTrainerUndo(last.reviewId);
      else await undoReview({ clientReviewId: last.reviewId });
    } catch (error) {
      logger.warn("algorithm_trainer.undo_failed", { error: String(error) });
      toast.error("That answer couldn't be undone.");
    }
  }, [history, toast, undoReview]);

  const finished = card === null;
  const firstAnswers = new Map<string, Answer>();
  for (const a of session.answers) {
    if (!firstAnswers.has(a.key)) firstAnswers.set(a.key, a);
  }
  const remembered = [...firstAnswers.values()].filter((a) => a.rating !== "again").length;
  const summary = { practised: firstAnswers.size, remembered };

  useEffect(() => {
    if (!finished || summaryRecorded.current || session.answers.length === 0) return;
    summaryRecorded.current = true;
    const timed = session.answers.flatMap((a) => (a.recallMs === null ? [] : [a.recallMs]));
    // Only feeds usage reports, so a failure isn't worth interrupting the user.
    const report = {
      mode,
      casesReviewed: summary.practised,
      averageRecallMs:
        timed.length > 0 ? timed.reduce((sum, ms) => sum + ms, 0) / timed.length : undefined,
      accuracyRate: (summary.remembered / summary.practised) * 100,
      durationMs: Date.now() - startedAt.current,
    };
    (outboxRef.current.ready
      ? outboxRef.current.recordTrainer({ kind: "trainer.session", ...report, at: Date.now() })
      : recordSession(report)
    ).catch((error) => {
      logger.warn("algorithm_trainer.session_summary_failed", { error: String(error) });
    });
  }, [finished, mode, recordSession, session.answers, summary.practised, summary.remembered]);

  // Without offline storage, Convex resends queued answers after a dropped
  // connection, but only while the tab is open. (Stored answers survive.)
  useEffect(() => {
    if (pending === 0 || outboxRef.current.ready) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending]);

  return {
    card,
    item,
    memory: item ? session.memory[item.key] : null,
    /** Changes with every card, including repeats, so card state resets. */
    cardId: `${card?.key}:${card?.phase}:${session.answers.length}`,
    remaining: new Set(session.queue.map((c) => c.key)).size,
    total: items.length,
    summary,
    finished,
    pending,
    failedNames,
    canUndo: history.length > 0,
    finishIntro,
    skip,
    answer,
    undo,
  };
}

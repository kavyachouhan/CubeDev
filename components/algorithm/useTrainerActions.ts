"use client";

import { useCallback } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { AlgorithmRef, Focus } from "@/convex/trainerModel";
import { useToast } from "@/components/ui";
import { localDay } from "@/lib/algorithms/day";
import { logger } from "@/lib/logger";

const UNDO_MS = 10_000;

/**
 * Changes to what the user is learning, with the same feedback everywhere.
 * Each resolves to whether it worked.
 */
export function useTrainerActions() {
  const toast = useToast();
  const markKnownMutation = useMutation(api.trainer.markKnown);
  const undoKnownMutation = useMutation(api.trainer.undoKnown);
  const startMutation = useMutation(api.trainer.startLearning);
  const resetMutation = useMutation(api.trainer.resetProgress);
  const focusMutation = useMutation(api.trainer.setFocus);

  const attempt = useCallback(
    async (event: string, message: string, action: () => Promise<void>) => {
      try {
        await action();
        return true;
      } catch (error) {
        logger.error(`algorithm_trainer.${event}_failed`, { error: String(error) });
        toast.error(message);
        return false;
      }
    },
    [toast],
  );

  const undoKnown = useCallback(
    (refs: AlgorithmRef[]) =>
      attempt("undo_known", "Couldn't undo that. Please try again.", async () => {
        const { restored } = await undoKnownMutation({ refs });
        if (restored === 0) toast.info("Already reviewed since, so there's nothing to undo.");
        else {
          toast.success(
            restored === 1 ? "Back to where it was" : `${restored} algorithms back to where they were`,
          );
        }
      }),
    [attempt, toast, undoKnownMutation],
  );

  const markKnown = useCallback(
    (refs: AlgorithmRef[]) =>
      attempt("mark_known", "Couldn't mark as known. Please try again.", async () => {
        const { marked } = await markKnownMutation({ refs, day: localDay(new Date()) });
        if (marked.length === 0) {
          toast.info("These are already in review.");
          return;
        }
        toast.success(
          marked.length === 1 ? "Marked as known" : `${marked.length} algorithms marked as known`,
          {
            description: "We'll check you still remember in about a week.",
            duration: UNDO_MS,
            action: { label: "Undo", onClick: () => void undoKnown(marked) },
          },
        );
      }),
    [attempt, markKnownMutation, toast, undoKnown],
  );

  const startLearning = useCallback(
    (ref: AlgorithmRef, preferredAlgId?: Parameters<typeof startMutation>[0]["preferredAlgId"]) =>
      attempt("start", "Couldn't start learning this. Please try again.", async () => {
        await startMutation({ ref, preferredAlgId, day: localDay(new Date()) });
      }),
    [attempt, startMutation],
  );

  const resetProgress = useCallback(
    (ref: AlgorithmRef) =>
      attempt("reset", "Couldn't reset this algorithm. Please try again.", async () => {
        await resetMutation({ ref, day: localDay(new Date()) });
        toast.success("Progress reset");
      }),
    [attempt, resetMutation, toast],
  );

  const setFocus = useCallback(
    (focus: Focus, name: string) =>
      attempt("set_focus", "Couldn't change your focus. Please try again.", async () => {
        await focusMutation({ focus });
        toast.success(`Now learning ${name}`);
      }),
    [attempt, focusMutation, toast],
  );

  return { markKnown, undoKnown, startLearning, resetProgress, setFocus };
}

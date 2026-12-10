import { useCallback } from "react";
import { useDatabaseSync } from "./useDatabaseSync";
import { useLocalStorageManager } from "./useLocalStorageManager";
import { Id } from "../../../convex/_generated/dataModel";
import type { TimerRecord } from "@/lib/stats-utils";
import {
  markPenalty,
  solveFinalTime,
  type Penalty,
  type PenaltyCommand,
} from "@/lib/cubing/penalty";

interface Session {
  id: string;
  name: string;
  event: string;
  createdAt: Date;
  solveCount: number;
  convexId?: string;
}

export const useSolveOperations = (
  userId?: string,
  updateSessionSolveCount?: (sessionId: string, count: number) => Promise<void>
) => {
  const { saveDbSolve, deleteDbSolve, updateDbSolve } = useDatabaseSync(userId);

  const { saveToCache } = useLocalStorageManager(userId);

  // Save new solve
  const saveSolve = useCallback(
    async (
      solve: Omit<TimerRecord, "id">,
      currentSession: Session,
      sessionHistory: TimerRecord[],
      addSolveToHistory: (solve: TimerRecord) => void
    ) => {
      if (!currentSession.convexId) return null;

      // Save to database
      const solveId = await saveDbSolve(
        solve,
        currentSession.convexId as Id<"sessions">
      );
      if (!solveId) return null;

      // Complete solve record with ID
      const completeSolve: TimerRecord = {
        ...solve,
        id: solveId,
      };

      // Add to local history
      addSolveToHistory(completeSolve);

      // Update session solve count
      const newSolveCount = sessionHistory.length + 1;
      if (updateSessionSolveCount) {
        await updateSessionSolveCount(currentSession.id, newSolveCount);
      }

      // Update cache
      saveToCache("history", [...sessionHistory, completeSolve]);

      return solveId;
    },
    [saveDbSolve, updateSessionSolveCount, saveToCache]
  );

  // Apply a penalty command to a solve. The penalty buttons, keyboard
  // shortcuts and the edit modal all land here (via markPenalty), so +2 on
  // top of an inspection +2 is +4 and OK clears both, everywhere.
  const applyPenalty = useCallback(
    async (
      solve: TimerRecord,
      command: PenaltyCommand,
      updateSolveInHistory: (
        solveId: string,
        updates: Partial<TimerRecord>
      ) => void
    ) => {
      const facts = markPenalty(
        {
          rawMs: solve.time,
          penalty: solve.penalty,
          inspectionPenalty: solve.inspectionPenalty ?? "none",
        },
        command
      );
      const updates = {
        penalty: facts.penalty,
        inspectionPenalty: facts.inspectionPenalty ?? "none",
        finalTime: solveFinalTime({
          time: solve.time,
          penalty: facts.penalty,
          inspectionPenalty: facts.inspectionPenalty,
          mbld: solve.mbld,
        }),
      };

      // Update database (the server recomputes finalTime the same way)
      const success = await updateDbSolve(solve.id, updates);
      if (!success) return false;

      // Update local history
      updateSolveInHistory(solve.id, updates);

      return true;
    },
    [updateDbSolve]
  );

  // Delete solve
  const deleteSolve = useCallback(
    async (
      solveId: string,
      currentSession: Session,
      sessionHistory: TimerRecord[],
      removeSolveFromHistory: (solveId: string) => void
    ) => {
      // Delete from database
      const success = await deleteDbSolve(solveId);
      if (!success) return false;

      // Remove from local history
      removeSolveFromHistory(solveId);

      // Update session solve count
      const newSolveCount = sessionHistory.length - 1;
      if (updateSessionSolveCount) {
        await updateSessionSolveCount(currentSession.id, newSolveCount);
      }

      // Update cache
      const updatedHistory = sessionHistory.filter(
        (solve) => solve.id !== solveId
      );
      saveToCache("history", updatedHistory);

      return true;
    },
    [deleteDbSolve, updateSessionSolveCount, saveToCache]
  );

  // Clear all solves in current session
  const clearSessionSolves = useCallback(
    async (
      sessionHistory: TimerRecord[],
      currentSession: Session,
      clearSessionFromHistory: (sessionId: string) => void
    ) => {
      // Delete all solves from database
      const deletePromises = sessionHistory.map((solve) =>
        deleteDbSolve(solve.id)
      );
      const results = await Promise.all(deletePromises);

      // Check if all deletes were successful
      const allDeleted = results.every((success) => success);
      if (!allDeleted) {
        console.error("Some solves failed to delete from database");
        return false;
      }

      // Clear from local history
      clearSessionFromHistory(currentSession.id);

      // Update session solve count
      if (updateSessionSolveCount) {
        await updateSessionSolveCount(currentSession.id, 0);
      }

      // Update cache
      saveToCache("history", []);

      return true;
    },
    [deleteDbSolve, updateSessionSolveCount, saveToCache]
  );

  // Update solve details
  const updateSolve = useCallback(
    async (
      solveId: string,
      updates: {
        notes?: string;
        tags?: string[];
        time?: number;
        penalty?: Penalty;
        inspectionPenalty?: Penalty;
        finalTime?: number;
      },
      updateSolveInHistory: (
        solveId: string,
        updates: Partial<TimerRecord>
      ) => void
    ) => {
      // Update database
      const success = await updateDbSolve(solveId, updates);
      if (!success) return false;

      // Update local history
      updateSolveInHistory(solveId, updates);

      return true;
    },
    [updateDbSolve]
  );

  return {
    saveSolve,
    applyPenalty,
    deleteSolve,
    clearSessionSolves,
    updateSolve,
  };
};
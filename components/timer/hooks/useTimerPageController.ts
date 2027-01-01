"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { useAccountQuery } from "@/lib/hooks/useAccountQuery";
import { api } from "@/convex/_generated/api";
import type { OwnerUser } from "@/convex/userProjection";
import { useUser } from "@/components/UserProvider";
import { useConfirmDelete } from "@/components/ui/useConfirmDelete";
import type { TimerRecord } from "@/lib/stats-utils";
import { normalizeEventId } from "@/lib/cubing/events";
import { setActivity } from "@/lib/activity";
import {
  markPenalty,
  formatMbldResult,
  formatResult,
  solveFinalTime,
  type MbldResult,
  type Penalty,
  type PenaltyCommand,
} from "@/lib/cubing/penalty";
import {
  useIsOffline,
  useOfflineSync,
  useServerReady,
} from "@/components/offline/OfflineSyncProvider";
import { useToast } from "@/components/ui/Toast";
import { clientSolveKey, newClientId, targetFor } from "@/lib/offline/outbox";
import { findSolve, mergePending } from "@/lib/offline/merge";
import {
  useExtendedStatsVisibility,
  type ExtendedStatsVisibility,
} from "../StatsVisibilitySettings";
import { useDatabaseSync } from "./useDatabaseSync";
import { useKeyboardShortcuts } from "./useKeyboardShortcuts";
import { useLocalStorageManager } from "./useLocalStorageManager";
import { useSessionState, type Session } from "./useSessionState";
import { useSolveOperations } from "./useSolveOperations";
import { useTimerState } from "./useTimerState";

export type { Penalty };
export type TimerMode = "normal" | "manual" | "stackmat";

/** Everything the timer knows about a finished attempt. */
export interface SolveInput {
  /** Raw time on the timer. */
  time: number;
  /** Manual penalty (manual entry, Stackmat penalty picker). */
  penalty?: Penalty;
  /** Automatic inspection penalty from the shared timer. */
  inspectionPenalty?: Penalty;
  mbld?: MbldResult;
  splits?: Array<{ phase: string; time: number }>;
  splitMethod?: string;
  timerMode?: TimerMode;
  notes?: string;
  tags?: string[];
}

/** An edit from the solve edit modal: the attempt's raw facts. */
export interface SolveEdit {
  time: number;
  penalty: Penalty;
  inspectionPenalty: Penalty;
}

/** Shortcuts whose handlers live in a layout-level component. */
export type RegisteredShortcut = "prev_scramble" | "toggle_manual_timer";

/** Values that change as the user solves. */
export interface TimerPageData {
  /** Non-null: consumers only render once `isPageLoading` is false. */
  currentSession: Session;
  sessions: Session[];
  selectedEvent: string;
  /** Empty while a scramble for the selected event is being generated. */
  currentScramble: string;
  scrambleError: string | null;
  /** Multi-Blind: the scramble holds `mbldCubes` scrambles, one per line. */
  isMultiScramble: boolean;
  mbldCubes: number;
  /** The scramble a solve will be recorded against; differs while stepping back. */
  activeScramble: string;
  /** Prefix of the scramble being hovered/tapped, for the preview. */
  partialScramble: string;
  /** Every session's solves — needed by shortcuts and the session list counts. */
  history: TimerRecord[];
  /** The current session's solves, database merged over local cache. */
  sessionSolves: TimerRecord[];
  lastSolveId: string | null;
  isTimerFocusMode: boolean;
  isImportModalOpen: boolean;
  extendedStatsVisibility: ExtendedStatsVisibility;
  /** The server can't be reached: solves are kept on this device. */
  isOffline: boolean;
}

/**
 * Handlers for the timer page. Every member is referentially stable, so this
 * object is created once and consumers that only need actions never re-render.
 */
export interface TimerPageActions {
  handleNewScramble: () => Promise<void>;
  handleEventChange: (event: string) => void;
  setMbldCubes: (cubes: number) => void;
  setPartialScramble: (scramble: string) => void;
  setActiveScramble: (scramble: string) => void;

  handleSessionChangeWithEvent: (session: Session) => void;
  handleCreateSession: (name: string, event: string) => Promise<void>;
  handleRenameSession: (sessionId: string, newName: string) => void;
  handleDeleteSession: (sessionId: string) => void;

  /** Saves a finished attempt and moves on to the next scramble. */
  handleRecordSolve: (input: SolveInput) => Promise<string | null>;
  /** Changes a solve's penalty through the shared markPenalty rules. */
  handleApplyPenalty: (solveId: string, command: PenaltyCommand) => Promise<void>;
  handleLastSolvePenalty: (command: PenaltyCommand) => void;
  handleDeleteSolve: (solveId: string) => Promise<void>;
  handleUpdateSolve: (
    solveId: string,
    notes?: string,
    tags?: string[],
  ) => Promise<void>;
  handleEditTime: (solveId: string, edit: SolveEdit) => Promise<void>;
  handleClearHistory: () => Promise<void>;
  handleImportSolves: (importedSolves: any[]) => Promise<void>;
  setIsImportModalOpen: (open: boolean) => void;

  handleTimerFocusChange: (isActive: boolean) => void;
  /** The timer is holding, inspecting or running: shortcuts stand down. */
  handleTimerActiveChange: (isActive: boolean) => void;
  registerShortcutHandler: (
    shortcut: RegisteredShortcut,
    handler: (() => void) | null,
  ) => void;
  toggleExtendedStat: (stat: keyof ExtendedStatsVisibility) => void;
}

export interface TimerPageController {
  /** Null until the session and database have loaded. */
  data: TimerPageData | null;
  actions: TimerPageActions;
  isPageLoading: boolean;
  /**
   * Offline on a device that has never opened the timer online, so there are
   * no sessions to record into yet.
   */
  isUnavailableOffline: boolean;
  gettingStarted: {
    isOpen: boolean;
    onClose: () => void;
    onImportNow: () => void;
    onCreateFocusedSession: () => void;
    isCreatingSession: boolean;
  };
  shortcutDelete: ReturnType<typeof useConfirmDelete<void>>;
}

/**
 * All timer page state and behaviour, independent of how it is laid out.
 *
 * This runs once per page. Keyboard shortcuts live here rather than in a layout
 * so that switching layouts cannot register a second set of global listeners.
 */
export function useTimerPageController(
  onTimerFocusChange?: (isActive: boolean) => void,
): TimerPageController {
  const { user } = useUser();
  const offline = useOfflineSync();
  // Read through a ref so the timer's actions stay stable while the outbox
  // state changes (its object is new on every sync update).
  const offlineRef = useRef(offline);
  offlineRef.current = offline;
  // Connected and signed in. Otherwise the page runs on this device's copy.
  const online = useServerReady();
  const toast = useToast();
  // Offline for certain (not just still connecting at startup).
  const isOfflineConfirmed = useIsOffline();

  const [partialScramble, setPartialScramble] = useState<string>("");
  const [activeScramble, setActiveScramble] = useState<string>("");
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isGettingStartedOpen, setIsGettingStartedOpen] = useState(false);
  const [hasAutoPromptedThisVisit, setHasAutoPromptedThisVisit] =
    useState(false);
  const [isCreatingFocusedSession, setIsCreatingFocusedSession] =
    useState(false);

  const [isTimerActive, setIsTimerActive] = useState(false);
  const shortcutHandlersRef = useRef<
    Partial<Record<RegisteredShortcut, () => void>>
  >({});

  const {
    history,
    selectedEvent,
    currentScramble,
    scrambleError,
    isMultiScramble,
    mbldCubes,
    setMbldCubes,
    lastSolveId,
    isTimerFocusMode,
    handleNewScramble,
    handleEventChange,
    addSolve,
    updateSolve,
    removeSolve,
    clearSessionHistory,
    setCompleteHistory,
    setTimerFocusMode,
    getSessionHistory,
    setLastSolveId,
  } = useTimerState();

  const {
    sessions,
    currentSession,
    isSessionsInitialized,
    isLoading: isSessionLoading,
    isFromCache: isSessionsFromCache,
    handleSessionChange,
    handleCreateSession: createSessionOnline,
    handleRenameSession: renameSessionOnline,
    handleDeleteSession: deleteSessionOnline,
    updateSessionSolveCount,
  } = useSessionState(user?.convexId, { useCache: !online });

  const {
    dbSolves,
    convertDbSolvesToLocal,
    isLoading: isDbLoading,
  } = useDatabaseSync(user?.convexId);

  const { loadFromCache, saveToCache } = useLocalStorageManager(user?.convexId);

  const {
    visibility: extendedStatsVisibility,
    toggleStat: toggleExtendedStat,
  } = useExtendedStatsVisibility();

  // Pagination cursor for the current session's solves
  const [sessionSolvesCursor, setSessionSolvesCursor] = useState<string | null>(
    null,
  );
  const [allSessionSolves, setAllSessionSolves] = useState<any[]>([]);

  const dbSessionSolvesResult = useAccountQuery(
    api.users.getSessionSolves,
    currentSession?.convexId
      ? {
          sessionId: currentSession.convexId as any,
          limit: 1000, // Load 1000 at a time for smoother experience
          cursor: sessionSolvesCursor || undefined,
        }
      : "skip",
  );

  // Accumulate solves as we paginate
  useEffect(() => {
    if (dbSessionSolvesResult?.solves) {
      setAllSessionSolves((prev) => {
        // First fetch (no cursor) replaces; later pages append
        if (!sessionSolvesCursor) {
          return dbSessionSolvesResult.solves;
        }
        const existingIds = new Set(prev.map((s: any) => s._id));
        const newSolves = dbSessionSolvesResult.solves.filter(
          (s: any) => !existingIds.has(s._id),
        );
        return [...prev, ...newSolves];
      });
    }
  }, [dbSessionSolvesResult, sessionSolvesCursor]);

  // Reset accumulated solves when session changes
  useEffect(() => {
    setAllSessionSolves([]);
    setSessionSolvesCursor(null);
  }, [currentSession?.convexId]);

  const dbSessionSolves = allSessionSolves;

  const batchImportSolves = useMutation(api.users.batchImportSolves);
  const dismissTimerImportOnboarding = useMutation(
    api.users.dismissTimerImportOnboarding,
  );
  const completeTimerImportOnboarding = useMutation(
    api.users.completeTimerImportOnboarding,
  );

  // getUserById returns the owner projection for the signed-in user.
  const userProfile = useAccountQuery(
    api.users.getUserById,
    user?.convexId
      ? {
          id: user.convexId,
        }
      : "skip",
  ) as Partial<OwnerUser> | null | undefined;

  const userSolveCount = useAccountQuery(
    api.users.getUserSolveCount,
    user?.convexId
      ? {
          userId: user.convexId as any,
        }
      : "skip",
  );

  const {
    saveSolve,
    deleteSolve,
    clearSessionSolves,
    updateSolve: updateSolveOperation,
  } = useSolveOperations(user?.convexId, updateSessionSolveCount);

  /**
   * Solves for the current session, database merged over local cache.
   *
   * Memoized because every consumer on the page needs the same list; computing
   * it per call site rebuilt a Map over up to 1000 solves several times a
   * render and handed each panel a fresh array identity.
   */
  const outboxOps = offline.state.ops;

  const sessionSolves = useMemo(() => {
    if (!currentSession) return [];

    // Local solves for this session
    const localSolves = getSessionHistory(currentSession.id);

    // Map keyed by id so database rows win over the local cache
    const solvesMap = new Map<string, TimerRecord>();
    localSolves.forEach((solve) => solvesMap.set(solve.id, solve));
    if (dbSessionSolves && currentSession.convexId) {
      convertDbSolvesToLocal(dbSessionSolves).forEach((solve) =>
        solvesMap.set(solve.id, solve),
      );
    }

    // Changes not yet on the server: new solves, edits, deletes
    const merged = mergePending(Array.from(solvesMap.values()), outboxOps, {
      sessionId: currentSession.convexId ?? currentSession.id,
    });

    // Newest first
    return merged.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
  }, [
    currentSession,
    getSessionHistory,
    dbSessionSolves,
    convertDbSolvesToLocal,
    outboxOps,
  ]);

  /** Every loaded solve, with changes still waiting in the outbox applied. */
  const mergedHistory = useMemo(
    () => mergePending(history, outboxOps),
    [history, outboxOps],
  );

  /** A solve by id, wherever it was loaded from. */
  const lookupSolve = useCallback(
    (solveId: string) =>
      findSolve(sessionSolves, solveId) ?? findSolve(mergedHistory, solveId),
    [sessionSolves, mergedHistory],
  );

  /**
   * Safety net: the controls for these are disabled offline (SessionList,
   * ImportExportButtons), so this only fires if one slips through.
   */
  const requireOnline = useCallback(
    (what: string) => {
      if (online) return true;
      toast.warning("You're offline", {
        description: `${what} will be available when you're back online. Your solves are safe on this device.`,
      });
      return false;
    },
    [online, toast],
  );

  const handleCreateSession = useCallback(
    async (name: string, event: string) => {
      if (!requireOnline("Creating a session")) return;
      await createSessionOnline(name, event);
    },
    [requireOnline, createSessionOnline],
  );

  const handleRenameSession = useCallback(
    (sessionId: string, newName: string) => {
      if (!requireOnline("Renaming a session")) return;
      void renameSessionOnline(sessionId, newName);
    },
    [requireOnline, renameSessionOnline],
  );

  const handleDeleteSession = useCallback(
    (sessionId: string) => {
      if (!requireOnline("Deleting a session")) return;
      void deleteSessionOnline(sessionId);
    },
    [requireOnline, deleteSessionOnline],
  );

  const handleTimerFocusChange = useCallback(
    (isActive: boolean) => {
      setTimerFocusMode(isActive);
      onTimerFocusChange?.(isActive);
    },
    [setTimerFocusMode, onTimerFocusChange],
  );

  const handleTimerActiveChange = useCallback((isActive: boolean) => {
    setIsTimerActive(isActive);
    // App-wide signal so prompts (feedback) never interrupt a solve.
    setActivity("timer", isActive);
  }, []);

  useEffect(() => () => setActivity("timer", false), []);

  const registerShortcutHandler = useCallback(
    (shortcut: RegisteredShortcut, handler: (() => void) | null) => {
      if (handler) shortcutHandlersRef.current[shortcut] = handler;
      else delete shortcutHandlersRef.current[shortcut];
    },
    [],
  );

  const handleSessionChangeWithEvent = useCallback(
    (session: Session) => {
      handleSessionChange(session);
      // Keep the selected event in step with the session's own event
      if (normalizeEventId(session.event) !== selectedEvent) {
        handleEventChange(session.event);
      }
    },
    [handleSessionChange, handleEventChange, selectedEvent],
  );

  const handleNextSession = useCallback(() => {
    if (!sessions || sessions.length === 0 || !currentSession) return;
    const currentIndex = sessions.findIndex((s) => s.id === currentSession.id);
    const nextIndex = (currentIndex + 1) % sessions.length;
    handleSessionChange(sessions[nextIndex]);
  }, [sessions, currentSession, handleSessionChange]);

  const handlePrevSession = useCallback(() => {
    if (!sessions || sessions.length === 0 || !currentSession) return;
    const currentIndex = sessions.findIndex((s) => s.id === currentSession.id);
    const prevIndex =
      currentIndex <= 0 ? sessions.length - 1 : currentIndex - 1;
    handleSessionChange(sessions[prevIndex]);
  }, [sessions, currentSession, handleSessionChange]);

  /**
   * Deletes a solve. Through the outbox it is hidden at once and removed on
   * the server when it can be reached; without offline storage it falls back
   * to deleting straight from the database.
   */
  const deleteSolveById = useCallback(
    async (solveId: string) => {
      if (!currentSession) return;
      const solve = lookupSolve(solveId);
      if (!solve) return;
      if (lastSolveId === solve.id) setLastSolveId(null);
      if (offlineRef.current.ready) {
        await offlineRef.current.recordDelete(targetFor(solve));
        return;
      }
      await deleteSolve(
        solve.serverId ?? solve.id,
        currentSession,
        getSessionHistory(currentSession.id),
        removeSolve,
      );
    },
    [
      currentSession,
      lookupSolve,
      lastSolveId,
      setLastSolveId,
      deleteSolve,
      getSessionHistory,
      removeSolve,
    ],
  );

  const handleDeleteLastSolve = useCallback(async () => {
    if (lastSolveId) await deleteSolveById(lastSolveId);
  }, [lastSolveId, deleteSolveById]);

  const clearCurrentSession = useCallback(async () => {
    if (!currentSession) return;
    if (offlineRef.current.ready) {
      // Only the solves this device knows can be deleted from here; the rest
      // would come back on reconnect.
      if (currentSession.solveCount > sessionSolves.length && !requireOnline("Clearing this session")) {
        return;
      }
      await offlineRef.current.recordDeletes(sessionSolves.map(targetFor));
      clearSessionHistory(currentSession.id);
      return;
    }
    await clearSessionSolves(
      getSessionHistory(currentSession.id).map((solve) => ({
        ...solve,
        id: solve.serverId ?? solve.id,
      })),
      currentSession,
      clearSessionHistory,
    );
  }, [
    currentSession,
    sessionSolves,
    requireOnline,
    clearSessionHistory,
    clearSessionSolves,
    getSessionHistory,
  ]);

  const shortcutDelete = useConfirmDelete(clearCurrentSession);

  /**
   * Records an edit to a solve: through the outbox when available (shown at
   * once, uploaded when possible), else straight to the database.
   */
  const editSolve = useCallback(
    async (
      solve: TimerRecord,
      updates: {
        time?: number;
        penalty?: Penalty;
        inspectionPenalty?: Penalty;
        notes?: string;
        tags?: string[];
      },
    ) => {
      if (offlineRef.current.ready) {
        const { notes, ...rest } = updates;
        await offlineRef.current.recordUpdate(targetFor(solve), {
          ...rest,
          ...(notes !== undefined && { comment: notes }),
        });
        return;
      }
      const finalTime = solveFinalTime({
        time: updates.time ?? solve.time,
        penalty: updates.penalty ?? solve.penalty,
        inspectionPenalty: updates.inspectionPenalty ?? solve.inspectionPenalty,
        mbld: solve.mbld,
      });
      await updateSolveOperation(
        solve.serverId ?? solve.id,
        { ...updates, finalTime },
        (_id, changes) => updateSolve(solve.id, changes),
      );
    },
    [updateSolveOperation, updateSolve],
  );

  // Penalty buttons, keyboard shortcuts and the edit modal all go through
  // the same shared markPenalty rules, so +2 on top of an inspection +2 is
  // +4 and OK clears both, everywhere.
  const handleApplyPenalty = useCallback(
    async (solveId: string, command: PenaltyCommand) => {
      const solve = lookupSolve(solveId);
      if (!solve) return;
      const facts = markPenalty(
        {
          rawMs: solve.time,
          penalty: solve.penalty,
          inspectionPenalty: solve.inspectionPenalty ?? "none",
        },
        command,
      );
      await editSolve(solve, {
        penalty: facts.penalty,
        inspectionPenalty: facts.inspectionPenalty ?? "none",
      });
    },
    [lookupSolve, editSolve],
  );

  const handleMarkDnf = useCallback(() => {
    if (lastSolveId) void handleApplyPenalty(lastSolveId, "DNF");
  }, [lastSolveId, handleApplyPenalty]);

  const handleMarkPlus2 = useCallback(() => {
    if (lastSolveId) void handleApplyPenalty(lastSolveId, "+2");
  }, [lastSolveId, handleApplyPenalty]);

  const handleMarkOk = useCallback(() => {
    if (lastSolveId) void handleApplyPenalty(lastSolveId, "OK");
  }, [lastSolveId, handleApplyPenalty]);

  const handlePrevScramble = useCallback(() => {
    shortcutHandlersRef.current.prev_scramble?.();
  }, []);

  const handleToggleManualTimer = useCallback(() => {
    shortcutHandlersRef.current.toggle_manual_timer?.();
  }, []);

  // Registered once per page, never per layout
  useKeyboardShortcuts({
    onEventChange: handleEventChange,
    onNextScramble: handleNewScramble,
    onPrevScramble: handlePrevScramble,
    onToggleManualTimer: handleToggleManualTimer,
    onClearSession: () => {
      if (currentSession) shortcutDelete.request();
    },
    onDeleteLastSolve: handleDeleteLastSolve,
    onNextSession: handleNextSession,
    onPrevSession: handlePrevSession,
    onMarkDnf: handleMarkDnf,
    onMarkPlus2: handleMarkPlus2,
    onMarkOk: handleMarkOk,
    // Stand down whenever the timer owns the keyboard, focus mode or not
    timerRunning: isTimerActive,
    isTimerPage: true,
  });

  // Seed the complete history from the database, else the local cache.
  // Until the database can answer (offline, connecting, signed out), use
  // this device's copy.
  useEffect(() => {
    if (!isSessionsInitialized) return;
    if (dbSolves === undefined) {
      if (online) return;
      const cachedHistory = loadFromCache("history", [] as TimerRecord[]);
      if (cachedHistory.length > 0) setCompleteHistory(cachedHistory);
      return;
    }

    if (dbSolves && dbSolves.length > 0) {
      const solveHistory = convertDbSolvesToLocal(dbSolves);
      setCompleteHistory(solveHistory);
      saveToCache("history", solveHistory);
    } else {
      // The account has no solves: a cached copy would bring back deleted ones.
      setCompleteHistory([]);
      saveToCache("history", []);
    }
  }, [
    isSessionsInitialized,
    dbSolves,
    online,
    convertDbSolvesToLocal,
    saveToCache,
    loadFromCache,
    setCompleteHistory,
  ]);

  // Follow the current scramble unless the user has stepped back. An empty
  // scramble (new event, still generating) clears the old one everywhere so
  // the preview never shows the previous event's scramble.
  useEffect(() => {
    setActiveScramble(currentScramble);
    setPartialScramble("");
  }, [currentScramble]);

  const handleRecordSolve = useCallback(
    async (input: SolveInput) => {
      if (!currentSession) return null;

      const scrambleToUse = activeScramble || currentScramble;
      const penalty = input.penalty ?? "none";
      const inspectionPenalty = input.inspectionPenalty ?? "none";
      const solve = {
        time: input.time,
        timestamp: new Date(),
        scramble: scrambleToUse,
        penalty,
        inspectionPenalty,
        mbld: input.mbld,
        finalTime: solveFinalTime({
          time: input.time,
          penalty,
          inspectionPenalty,
          mbld: input.mbld,
        }),
        event: selectedEvent,
        sessionId: currentSession.id,
        notes: input.notes,
        tags: input.tags,
        splits: input.splits,
        splitMethod: input.splitMethod,
        timerMode: input.timerMode,
      };

      // Local first: the solve is stored on this device before anything
      // else happens, so it survives going offline or closing the tab, and
      // the next scramble never waits on the network.
      if (offlineRef.current.ready && currentSession.convexId) {
        const clientSolveId = newClientId();
        try {
          await offlineRef.current.recordCreate({
            clientSolveId,
            sessionId: currentSession.convexId,
            event: solve.event,
            scramble: solve.scramble,
            time: solve.time,
            penalty: solve.penalty,
            inspectionPenalty: solve.inspectionPenalty,
            mbld: solve.mbld,
            comment: solve.notes,
            tags: solve.tags,
            splits: solve.splits,
            splitMethod: solve.splitMethod,
            timerMode: solve.timerMode,
            solvedAt: solve.timestamp.getTime(),
          });
          const id = clientSolveKey(clientSolveId);
          setLastSolveId(id);
          await handleNewScramble();
          return id;
        } catch (error) {
          console.error("Couldn't store the solve on this device", error);
          // Storage is unavailable or full: fall through to the database.
        }
      }

      // No offline storage: straight to the database, if it can be reached.
      // (Offline that would wait forever, and the solve would be lost.)
      if (!online) {
        toast.error("Couldn't save that solve", {
          description: `This device's storage is unavailable or full. Note it down: ${
            solve.mbld ? formatMbldResult({ ...solve.mbld, timeMs: solve.time }) : formatResult(solve.finalTime)
          }.`,
          duration: Infinity,
        });
        return null;
      }
      const solveId = await saveSolve(
        solve,
        currentSession,
        getSessionHistory(currentSession.id),
        addSolve,
      );

      if (solveId) {
        await handleNewScramble();
      } else {
        toast.error("Couldn't save that solve", {
          description: "Check your connection and try again.",
        });
      }

      return solveId;
    },
    [
      currentSession,
      activeScramble,
      currentScramble,
      selectedEvent,
      toast,
      setLastSolveId,
      saveSolve,
      getSessionHistory,
      addSolve,
      handleNewScramble,
      online,
    ],
  );

  const handleDeleteSolve = deleteSolveById;

  const handleClearHistory = clearCurrentSession;

  const handleImportSolves = useCallback(
    async (importedSolves: any[]) => {
      if (!currentSession || !currentSession.convexId || !user?.convexId) {
        console.error("No current session or user not synced to database");
        return;
      }
      if (!online) {
        // Imports are large and rare: they go straight to the database.
        throw new Error("Import is available when you're back online. Your solves are safe on this device.");
      }

      console.log(
        `Starting batch import of ${importedSolves.length} solves...`,
      );

      try {
        const solvesToImport = importedSolves.map((importedSolve) => ({
          event: normalizeEventId(importedSolve.event || selectedEvent),
          scramble: importedSolve.scramble || "",
          time: importedSolve.time,
          penalty: (importedSolve.penalty || "none") as Penalty,
          inspectionPenalty: importedSolve.inspectionPenalty as
            | Penalty
            | undefined,
          mbld: importedSolve.mbld as MbldResult | undefined,
          finalTime: solveFinalTime(importedSolve),
          timestamp: new Date(importedSolve.timestamp).getTime(),
          comment: importedSolve.notes,
          tags: importedSolve.tags,
        }));

        // Chunk to the per-mutation cap; there is no overall import size limit
        const IMPORT_BATCH_SIZE = 2000;
        let importedCount = 0;
        let totalAttempted = 0;
        for (let i = 0; i < solvesToImport.length; i += IMPORT_BATCH_SIZE) {
          const chunk = solvesToImport.slice(i, i + IMPORT_BATCH_SIZE);
          const result = await batchImportSolves({
            userId: user.convexId as any,
            sessionId: currentSession.convexId as any,
            solves: chunk,
          });
          importedCount += result.importedCount;
          totalAttempted += result.totalAttempted;
        }
        const result = { importedCount, totalAttempted };

        console.log(
          `Batch import completed: ${result.importedCount}/${result.totalAttempted} solves imported`,
        );

        const localSolves = importedSolves.map((importedSolve, index) => ({
          id: `imported-${Date.now()}-${index}`,
          time: importedSolve.time,
          timestamp: new Date(importedSolve.timestamp),
          scramble: importedSolve.scramble || "",
          penalty: (importedSolve.penalty || "none") as Penalty,
          inspectionPenalty: importedSolve.inspectionPenalty as
            | Penalty
            | undefined,
          mbld: importedSolve.mbld as MbldResult | undefined,
          finalTime: solveFinalTime(importedSolve),
          event: normalizeEventId(importedSolve.event || selectedEvent),
          sessionId: currentSession.id,
          notes: importedSolve.notes,
          tags: importedSolve.tags,
        }));

        localSolves.forEach((solve) => addSolve(solve));

        const newSolveCount = sessionSolves.length + result.importedCount;
        await updateSessionSolveCount(currentSession.id, newSolveCount);

        console.log(`Successfully imported ${result.importedCount} solves!`);

        if (result.importedCount > 0) {
          try {
            await completeTimerImportOnboarding({
              userId: user.convexId as any,
            });
          } catch (completionError) {
            console.error(
              "Failed to mark timer onboarding as completed:",
              completionError,
            );
          }
        }

        if (result.importedCount < result.totalAttempted) {
          console.warn(
            `${result.totalAttempted - result.importedCount} solves failed to import`,
          );
        }
      } catch (error) {
        console.error("Batch import failed:", error);
        throw error;
      }
    },
    [
      currentSession,
      selectedEvent,
      user?.convexId,
      online,
      batchImportSolves,
      completeTimerImportOnboarding,
      addSolve,
      sessionSolves,
      updateSessionSolveCount,
    ],
  );

  const canEvaluateOnboarding =
    Boolean(user?.convexId) &&
    online &&
    isSessionsInitialized &&
    !isDbLoading &&
    !isSessionLoading &&
    userProfile !== undefined &&
    userSolveCount !== undefined;

  const hasAnySolves = typeof userSolveCount === "number" && userSolveCount > 0;
  const isOnboardingCompleted = Boolean(
    userProfile?.timerImportOnboardingCompletedAt,
  );
  const nextPromptAt = userProfile?.timerImportOnboardingNextPromptAt ?? 0;
  const shouldShowGettingStarted =
    canEvaluateOnboarding &&
    !hasAnySolves &&
    !isOnboardingCompleted &&
    Date.now() >= nextPromptAt;

  useEffect(() => {
    if (!shouldShowGettingStarted) {
      setHasAutoPromptedThisVisit(false);
      return;
    }

    if (hasAutoPromptedThisVisit) {
      return;
    }

    setIsGettingStartedOpen(true);
    setHasAutoPromptedThisVisit(true);
  }, [shouldShowGettingStarted, hasAutoPromptedThisVisit]);

  const handleDismissGettingStarted = useCallback(async () => {
    setIsGettingStartedOpen(false);

    if (!user?.convexId) return;

    try {
      await dismissTimerImportOnboarding({
        userId: user.convexId as any,
      });
    } catch (error) {
      console.error("Failed to dismiss timer onboarding:", error);
    }
  }, [dismissTimerImportOnboarding, user?.convexId]);

  const handleOpenImportFromOnboarding = useCallback(() => {
    setIsGettingStartedOpen(false);
    setIsImportModalOpen(true);
  }, []);

  const getFocusedSessionName = useCallback(() => {
    const baseName = "Focused Session";
    const existingNames = new Set(
      (sessions || []).map((session) => session.name.toLowerCase()),
    );

    if (!existingNames.has(baseName.toLowerCase())) {
      return baseName;
    }

    let suffix = 2;
    let candidate = `${baseName} ${suffix}`;
    while (existingNames.has(candidate.toLowerCase())) {
      suffix += 1;
      candidate = `${baseName} ${suffix}`;
    }

    return candidate;
  }, [sessions]);

  const handleCreateFocusedSession = useCallback(async () => {
    if (!user?.convexId || isCreatingFocusedSession) return;

    setIsCreatingFocusedSession(true);

    try {
      await handleCreateSession(getFocusedSessionName(), selectedEvent);
      await dismissTimerImportOnboarding({
        userId: user.convexId as any,
      });
      setIsGettingStartedOpen(false);
    } catch (error) {
      console.error("Failed to create focused session:", error);
    } finally {
      setIsCreatingFocusedSession(false);
    }
  }, [
    user?.convexId,
    isCreatingFocusedSession,
    handleCreateSession,
    getFocusedSessionName,
    selectedEvent,
    dismissTimerImportOnboarding,
  ]);

  const handleUpdateSolve = useCallback(
    async (solveId: string, notes?: string, tags?: string[]) => {
      const solve = lookupSolve(solveId);
      if (!solve) return;
      await editSolve(solve, { notes, tags });
    },
    [lookupSolve, editSolve],
  );

  const handleEditTime = useCallback(
    async (solveId: string, edit: SolveEdit) => {
      const solve = lookupSolve(solveId);
      if (!solve) return;
      await editSolve(solve, {
        time: edit.time,
        penalty: edit.penalty,
        inspectionPenalty: edit.inspectionPenalty,
      });
    },
    [lookupSolve, editSolve],
  );

  const handleLastSolvePenalty = useCallback(
    (command: PenaltyCommand) => {
      if (lastSolveId) {
        handleApplyPenalty(lastSolveId, command);
      }
    },
    [lastSolveId, handleApplyPenalty],
  );

  // Offline, the database never answers: the page runs on this device's
  // cached sessions and solves instead of waiting.
  const isServingFromCache = isSessionsFromCache || !online;
  const isWaitingForData =
    !currentSession || (!isServingFromCache && (isDbLoading || isSessionLoading));
  // Once shown, the timer stays: going back to a skeleton while a connection
  // comes back would throw away a running solve.
  const hasShownRef = useRef(false);
  if (!isWaitingForData) hasShownRef.current = true;
  const isPageLoading = !currentSession || (isWaitingForData && !hasShownRef.current);
  const isUnavailableOffline =
    isOfflineConfirmed && !currentSession && !isSessionsInitialized;

  const data = useMemo<TimerPageData | null>(() => {
    if (!currentSession) return null;
    return {
      currentSession,
      sessions,
      selectedEvent,
      currentScramble,
      scrambleError,
      isMultiScramble,
      mbldCubes,
      activeScramble,
      partialScramble,
      history: mergedHistory,
      sessionSolves,
      lastSolveId,
      isTimerFocusMode,
      isImportModalOpen,
      extendedStatsVisibility,
      isOffline: !online,
    };
  }, [
    currentSession,
    sessions,
    selectedEvent,
    currentScramble,
    scrambleError,
    isMultiScramble,
    mbldCubes,
    activeScramble,
    partialScramble,
    mergedHistory,
    sessionSolves,
    lastSolveId,
    isTimerFocusMode,
    isImportModalOpen,
    extendedStatsVisibility,
    online,
  ]);

  const actions = useMemo<TimerPageActions>(
    () => ({
      handleNewScramble,
      handleEventChange,
      setMbldCubes,
      setPartialScramble,
      setActiveScramble,
      handleSessionChangeWithEvent,
      handleCreateSession,
      handleRenameSession,
      handleDeleteSession,
      handleRecordSolve,
      handleApplyPenalty,
      handleLastSolvePenalty,
      handleDeleteSolve,
      handleUpdateSolve,
      handleEditTime,
      handleClearHistory,
      handleImportSolves,
      setIsImportModalOpen,
      handleTimerFocusChange,
      handleTimerActiveChange,
      registerShortcutHandler,
      toggleExtendedStat,
    }),
    [
      handleNewScramble,
      handleEventChange,
      setMbldCubes,
      handleSessionChangeWithEvent,
      handleCreateSession,
      handleRenameSession,
      handleDeleteSession,
      handleRecordSolve,
      handleApplyPenalty,
      handleLastSolvePenalty,
      handleDeleteSolve,
      handleUpdateSolve,
      handleEditTime,
      handleClearHistory,
      handleImportSolves,
      handleTimerFocusChange,
      handleTimerActiveChange,
      registerShortcutHandler,
      toggleExtendedStat,
    ],
  );

  const gettingStarted = useMemo(
    () => ({
      isOpen: isGettingStartedOpen,
      onClose: handleDismissGettingStarted,
      onImportNow: handleOpenImportFromOnboarding,
      onCreateFocusedSession: handleCreateFocusedSession,
      isCreatingSession: isCreatingFocusedSession,
    }),
    [
      isGettingStartedOpen,
      handleDismissGettingStarted,
      handleOpenImportFromOnboarding,
      handleCreateFocusedSession,
      isCreatingFocusedSession,
    ],
  );

  return {
    data,
    actions,
    isPageLoading,
    isUnavailableOffline,
    gettingStarted,
    shortcutDelete,
  };
}

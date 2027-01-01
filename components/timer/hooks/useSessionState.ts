import { useState, useEffect, useCallback, useRef } from "react";
import { useDatabaseSync } from "./useDatabaseSync";
import { useLocalStorageManager } from "./useLocalStorageManager";

export interface Session {
  id: string;
  name: string;
  event: string;
  createdAt: Date;
  solveCount: number;
  convexId?: string;
}

export interface SessionStateOptions {
  /**
   * The server can't be reached: open from the sessions cached on this
   * device instead of waiting for the database.
   */
  useCache?: boolean;
}

export const useSessionState = (
  userId?: string,
  { useCache = false }: SessionStateOptions = {},
) => {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [currentSession, setCurrentSession] = useState<Session | null>(null);
  const [isSessionsInitialized, setIsSessionsInitialized] = useState(false);
  const [isFromCache, setIsFromCache] = useState(false);
  const currentSessionRef = useRef<Session | null>(null);
  currentSessionRef.current = currentSession;

  const {
    dbSessions,
    createDbSession,
    updateDbSession,
    deleteDbSession,
    convertDbSessionsToLocal,
    isLoading,
  } = useDatabaseSync(userId);

  const { loadFromCache, saveToCache } = useLocalStorageManager(userId);

  // Initialize sessions from database or cache
  useEffect(() => {
    // Already initialized
    if (isSessionsInitialized) return;

    // Offline (or still connecting): open from this device's cache. The
    // database's sessions replace these as soon as they arrive.
    if (dbSessions === undefined) {
      if (!useCache) return;
      const cached = loadFromCache("sessions", [] as Session[]);
      if (cached.length === 0) return;
      const cachedCurrent = loadFromCache("currentSession", null) as Session | null;
      setSessions(cached);
      setCurrentSession(
        cached.find((s) => s.id === cachedCurrent?.id) ?? cached[0],
      );
      setIsFromCache(true);
      setIsSessionsInitialized(true);
      return;
    }

    const initializeSessions = async () => {
      let allSessions: Session[] = [];
      let defaultSession: Session | null = null;

      // If database sessions exist, use them
      if (dbSessions && dbSessions.length > 0) {
        // Convert database sessions to local format
        allSessions = convertDbSessionsToLocal(dbSessions);

        // Try to load the previously selected session from cache
        const cachedCurrentSession = loadFromCache(
          "currentSession",
          null
        ) as Session | null;
        if (
          cachedCurrentSession &&
          allSessions.find((s) => s.id === cachedCurrentSession.id)
        ) {
          // Use cached session if it exists in database sessions
          defaultSession =
            allSessions.find((s) => s.id === cachedCurrentSession.id) ||
            allSessions[0];
        } else {
          defaultSession = allSessions[0];
        }
      } else {
        // No database sessions - try to load from cache
        const sessionName = "Session 1";
        const event = "333";
        const newSessionId = await createDbSession(sessionName, event);

        if (newSessionId) {
          defaultSession = {
            id: newSessionId,
            name: sessionName,
            event,
            createdAt: new Date(),
            solveCount: 0,
            convexId: newSessionId,
          };
          allSessions = [defaultSession];
        }
      }

      // Update state
      setSessions(allSessions);
      setCurrentSession(defaultSession);

      // Save to cache
      if (allSessions.length > 0) {
        saveToCache("sessions", allSessions);
        if (defaultSession) {
          saveToCache("currentSession", defaultSession);
        }
      }

      setIsSessionsInitialized(true);
    };

    initializeSessions();
  }, [
    dbSessions,
    isSessionsInitialized,
    useCache,
    createDbSession,
    convertDbSessionsToLocal,
    loadFromCache,
    saveToCache,
  ]);

  // Keep the list in step with the database: sessions made, renamed or
  // deleted here or on another device, and solve counts from synced solves.
  useEffect(() => {
    if (!isSessionsInitialized || !dbSessions || dbSessions.length === 0) return;
    const fresh = convertDbSessionsToLocal(dbSessions);
    setSessions(fresh);
    setIsFromCache(false);
    saveToCache("sessions", fresh);

    const current = currentSessionRef.current;
    const next = fresh.find((s) => s.id === current?.id) ?? fresh[0];
    if (
      !current ||
      next.id !== current.id ||
      next.name !== current.name ||
      next.solveCount !== current.solveCount ||
      next.event !== current.event
    ) {
      setCurrentSession(next);
      saveToCache("currentSession", next);
    }
  }, [dbSessions, isSessionsInitialized, convertDbSessionsToLocal, saveToCache]);

  // Handle changing current session
  const handleSessionChange = useCallback(
    (session: Session) => {
      setCurrentSession(session);
      saveToCache("currentSession", session);
    },
    [saveToCache]
  );

  // Handle creating new session
  const handleCreateSession = useCallback(
    async (name: string, event: string) => {
      if (!userId) return;

      const newSessionId = await createDbSession(name, event);
      if (!newSessionId) return;

      const newSession: Session = {
        id: newSessionId,
        name,
        event,
        createdAt: new Date(),
        solveCount: 0,
        convexId: newSessionId,
      };

      // Update local state
      const updatedSessions = [...sessions, newSession];
      setSessions(updatedSessions);
      setCurrentSession(newSession);

      // Update cache
      saveToCache("sessions", updatedSessions);
      saveToCache("currentSession", newSession);
    },
    [userId, sessions, createDbSession, saveToCache]
  );

  // Handle renaming session
  const handleRenameSession = useCallback(
    async (sessionId: string, newName: string) => {
      // Update in database
      const success = await updateDbSession(sessionId, { name: newName });
      if (!success) return;

      // Update local state
      const updatedSessions = sessions.map((session) =>
        session.id === sessionId ? { ...session, name: newName } : session
      );
      setSessions(updatedSessions);

      // Update current session if it's the one being renamed
      if (currentSession?.id === sessionId) {
        const updatedCurrentSession = { ...currentSession, name: newName };
        setCurrentSession(updatedCurrentSession);
        saveToCache("currentSession", updatedCurrentSession);
      }

      // Update cache
      saveToCache("sessions", updatedSessions);
    },
    [sessions, currentSession, updateDbSession, saveToCache]
  );

  // Handle deleting session
  const handleDeleteSession = useCallback(
    async (sessionId: string) => {
      if (sessions.length <= 1) return; // Prevent deleting last session

      // Delete from database
      const success = await deleteDbSession(sessionId);
      if (!success) return;

      // Update local state
      const updatedSessions = sessions.filter(
        (session) => session.id !== sessionId
      );
      setSessions(updatedSessions);

      // If the deleted session was the current one, switch to another session
      if (currentSession?.id === sessionId) {
        const newCurrentSession = updatedSessions[0];
        setCurrentSession(newCurrentSession);
        saveToCache("currentSession", newCurrentSession);
      }

      // Update cache
      saveToCache("sessions", updatedSessions);
    },
    [sessions, currentSession, deleteDbSession, saveToCache]
  );

  // Update solve count for a session (locally only)
  const updateSessionSolveCount = useCallback(
    async (sessionId: string, count: number) => {
      // Update local state
      const updatedSessions = sessions.map((session) =>
        session.id === sessionId ? { ...session, solveCount: count } : session
      );
      setSessions(updatedSessions);

      // Update current session if applicable
      if (currentSession?.id === sessionId) {
        const updatedCurrentSession = { ...currentSession, solveCount: count };
        setCurrentSession(updatedCurrentSession);
        saveToCache("currentSession", updatedCurrentSession);
      }

      // Update cache
      saveToCache("sessions", updatedSessions);
    },
    [sessions, currentSession, saveToCache]
  );

  return {
    // State
    sessions,
    currentSession,
    isSessionsInitialized,
    isLoading,
    /** Showing this device's cached sessions until the database answers. */
    isFromCache,

    // Actions
    handleSessionChange,
    handleCreateSession,
    handleRenameSession,
    handleDeleteSession,
    updateSessionSolveCount,

    // Setters (for advanced use cases)
    setSessions,
    setCurrentSession,
  };
};
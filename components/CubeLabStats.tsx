"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { useUser } from "@/components/UserProvider";
import { useAccountQuery } from "@/lib/hooks/useAccountQuery";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { useSessionState } from "./timer/hooks/useSessionState";
import { useDatabaseSync } from "./timer/hooks/useDatabaseSync";
import { useLocalStorageManager } from "./timer/hooks/useLocalStorageManager";
import SolveHeatmap from "./stats/SolveHeatmap";
import StatsFilters from "./stats/StatsFilters";
import TimeProgressChart from "./stats/TimeProgressChart";
import TimeDistributionChart from "./stats/TimeDistributionChart";
import PersonalBestsCard from "./stats/PersonalBestsCard";
import StatsEmptyState from "./stats/StatsEmptyState";
import { StatsPageSkeleton } from "./stats/StatsSkeletons";
import { getCachedStats, cacheStats } from "@/lib/stats-cache";
import { User } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import type { TimerRecord as StoredTimerRecord } from "@/lib/stats-utils";
import { reviveSolve } from "@/lib/cubing/solve-io";
import { Alert } from "@/components/ui/Alert";
import { mergePending } from "@/lib/offline/merge";
import { pickNewest } from "@/lib/offline/cached-history";
import type { FunctionReturnType } from "convex/server";
import {
  useIsOffline,
  useOfflineSync,
  useServerReady,
} from "@/components/offline/OfflineSyncProvider";

type TimerRecord = StoredTimerRecord;

export type TimeFilter = "7d" | "30d" | "3m" | "6m" | "1y" | "all" | "custom";
export type EventFilter = string | "all";
export type SessionFilter = string | "all";
export type TimeRangeFilter =
  | "single"
  | "ao5"
  | "ao12"
  | "ao50"
  | "ao100"
  | "all";

/** The last lifetime statistics from the server, kept for offline. */
interface StatsSnapshot {
  savedAt: number;
  eventStats: FunctionReturnType<typeof api.users.getUserEventStats>;
  heatmap: Array<{ date: string; count: number }>;
}
const STATS_SNAPSHOT_KEY = "stats-snapshot";

interface FilterState {
  timeFilter: TimeFilter;
  eventFilter: EventFilter;
  sessionFilter: SessionFilter;
  timeRangeFilter: TimeRangeFilter;
  customTimeRange?: {
    startDate: string;
    endDate: string;
  };
  secondaryEventFilter?: string;
}

export default function CubeLabStats() {
  const { user } = useUser();
  // Connected and signed in. Otherwise this device's copy is the page.
  const online = useServerReady();
  const offline = useIsOffline();
  const sync = useOfflineSync();
  const syncState = sync.state;
  const syncRef = useRef(sync);
  syncRef.current = sync;
  const { sessions, isSessionsInitialized } = useSessionState(user?.convexId, {
    useCache: !online,
  });
  const { dbSolves, isLoading } = useDatabaseSync(user?.convexId);
  const { loadFromCache } = useLocalStorageManager(user?.convexId);

  // Precomputed event stats from the database
  const eventStats = useAccountQuery(
    api.users.getUserEventStats,
    user?.convexId ? { userId: user.convexId as any } : "skip",
  );

  // Lightweight heatmap data (date and count only) for the SolveHeatmap component, fetched separately for performance
  const heatmapRawData = useAccountQuery(
    api.users.getSolveHeatmapData,
    user?.convexId ? { userId: user.convexId as Id<"users"> } : "skip",
  );

  // Lifetime records and the heatmap cover more solves than this device
  // keeps, so the last answer is stored for offline.
  const [saved, setSaved] = useState<StatsSnapshot | null>(null);
  useEffect(() => {
    if (!sync.ready || !eventStats || !heatmapRawData) return;
    const snapshot: StatsSnapshot = {
      savedAt: Date.now(),
      eventStats,
      heatmap: heatmapRawData.map((d) => ({ date: d.date, count: d.count })),
    };
    void syncRef.current.writeCache(STATS_SNAPSHOT_KEY, snapshot).catch(() => undefined);
  }, [sync.ready, eventStats, heatmapRawData]);
  useEffect(() => {
    if (!sync.ready || online) return;
    let cancelled = false;
    void syncRef.current
      .readCache<StatsSnapshot>(STATS_SNAPSHOT_KEY)
      .then((snapshot) => {
        if (!cancelled && snapshot) setSaved(snapshot);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [sync.ready, online]);

  const heatmapData = heatmapRawData ?? saved?.heatmap;

  const [filters, setFilters] = useState<FilterState>({
    timeFilter: "30d",
    eventFilter: "all",
    sessionFilter: "all",
    timeRangeFilter: "all",
  });

  const [solves, setSolves] = useState<TimerRecord[]>([]);
  const [isInitialized, setIsInitialized] = useState(false);
  const [isMounted, setIsMounted] = useState(false);

  // Handle client-side mounting
  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Initialize solves from cache first, then database
  useEffect(() => {
    if (!user?.convexId || !isMounted) return;

    const userId = user.convexId; // Extract to ensure TypeScript recognizes it's defined

    const initializeSolves = () => {
      if (dbSolves) {
        const allSolves: TimerRecord[] = dbSolves.map((solve) =>
          reviveSolve({
            id: solve._id,
            serverId: solve._id,
            clientSolveId: solve.clientSolveId,
            time: solve.time,
            timestamp: new Date(solve.solveDate),
            scramble: solve.scramble,
            penalty: solve.penalty,
            inspectionPenalty: solve.inspectionPenalty,
            mbld: solve.mbld,
            finalTime: solve.finalTime,
            event: solve.event,
            sessionId: solve.sessionId,
            notes: solve.comment,
            tags: solve.tags,
            splits: solve.splits,
            splitMethod: solve.splitMethod,
          }),
        );

        // Update state and cache
        setSolves(allSolves);
        cacheStats(userId, allSolves);
        setIsInitialized(true);
      } else {
        // Until the database answers (never, offline): this device's copy.
        // The timer and this page each keep one; use whichever is newer.
        setSolves(
          pickNewest(
            loadFromCache("history", []) as TimerRecord[],
            (getCachedStats(userId) ?? []) as TimerRecord[],
          ),
        );
        setIsInitialized(true);
      }
    };

    // Only initialize when sessions are ready (offline: from this device)
    if (isSessionsInitialized || !isLoading || !online) {
      initializeSolves();
    }
  }, [
    user?.convexId,
    dbSolves,
    isSessionsInitialized,
    loadFromCache,
    isMounted,
    isLoading,
    online,
  ]);

  // Solves recorded but not yet synced count too, so practice offline shows
  // up in the numbers at once.
  const statsSolves = useMemo(
    () => mergePending(solves, syncState.ops),
    [solves, syncState.ops],
  );

  // Apply filters to solves
  const filteredSolves = useMemo(() => {
    if (!statsSolves.length) return [];

    let filtered = [...statsSolves];

    // Time filter
    if (filters.timeFilter === "custom" && filters.customTimeRange) {
      const startDate = new Date(filters.customTimeRange.startDate);
      const endDate = new Date(filters.customTimeRange.endDate);
      endDate.setHours(23, 59, 59, 999); // Include entire end date

      filtered = filtered.filter(
        (solve) => solve.timestamp >= startDate && solve.timestamp <= endDate,
      );
    } else if (filters.timeFilter !== "all") {
      const now = new Date();
      let cutoffDate = new Date();

      switch (filters.timeFilter) {
        case "7d":
          cutoffDate.setDate(now.getDate() - 7);
          break;
        case "30d":
          cutoffDate.setDate(now.getDate() - 30);
          break;
        case "3m":
          cutoffDate.setMonth(now.getMonth() - 3);
          break;
        case "6m":
          cutoffDate.setMonth(now.getMonth() - 6);
          break;
        case "1y":
          cutoffDate.setFullYear(now.getFullYear() - 1);
          break;
      }

      filtered = filtered.filter((solve) => solve.timestamp >= cutoffDate);
    }

    // Session filter (primary)
    if (filters.sessionFilter !== "all") {
      filtered = filtered.filter(
        (solve) => solve.sessionId === filters.sessionFilter,
      );

      // Secondary event filter (only applies when a specific session is selected)
      if (filters.secondaryEventFilter) {
        filtered = filtered.filter(
          (solve) => solve.event === filters.secondaryEventFilter,
        );
      }
    } else {
      // Event filter (only applies when all sessions are selected)
      if (filters.eventFilter !== "all") {
        filtered = filtered.filter(
          (solve) => solve.event === filters.eventFilter,
        );
      }
    }

    return filtered.sort(
      (a, b) => b.timestamp.getTime() - a.timestamp.getTime(),
    );
  }, [statsSolves, filters]);

  // Get available events from solves
  const availableEvents = useMemo(() => {
    const events = Array.from(new Set(statsSolves.map((solve) => solve.event)));
    return events.sort();
  }, [statsSolves]);

  // Get available sessions
  const availableSessions = useMemo(() => {
    return sessions.filter((session) =>
      statsSolves.some((solve) => solve.sessionId === session.id),
    );
  }, [sessions, statsSolves]);

  const handleFilterChange = (newFilters: Partial<FilterState>) => {
    setFilters((prev) => ({ ...prev, ...newFilters }));
  };

  // Don't render until mounted (prevents hydration errors)
  if (!isMounted) {
    return <StatsPageSkeleton />;
  }

  if (!user) {
    return (
      <div className="container-responsive py-4 md:py-8">
        <Card variant="static" className="max-w-md mx-auto">
          <EmptyState
            icon={<User />}
            title="Login required"
            description="Please log in to view your statistics."
          />
        </Card>
      </div>
    );
  }

  // Offline the database never answers; this device's copy is the page.
  if ((online && isLoading) || !isInitialized) {
    return <StatsPageSkeleton />;
  }

  if (statsSolves.length === 0) {
    return <StatsEmptyState />;
  }

  return (
    <div className="container-responsive py-4 md:py-8 space-y-4 md:space-y-6">
      {offline && (
        <Alert tone="warning" title="You're offline">
          Showing the solves on this device, including ones that haven&apos;t synced yet.{" "}
          {saved
            ? `All-time records and the activity heatmap are from ${new Date(saved.savedAt).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}.`
            : "All-time records and the activity heatmap will appear when you're back online."}
        </Alert>
      )}

      <StatsFilters
        filters={filters}
        onFilterChange={handleFilterChange}
        availableEvents={availableEvents}
        availableSessions={availableSessions}
        allSolveHistory={statsSolves}
      />

      <TimeProgressChart solves={filteredSolves} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-6 items-start">
        <PersonalBestsCard
          solves={filteredSolves}
          precomputedStats={eventStats ?? saved?.eventStats}
          selectedEvent={filters.eventFilter}
        />
        <TimeDistributionChart solves={filteredSolves} />
      </div>

      <SolveHeatmap heatmapData={heatmapData} />
    </div>
  );
}
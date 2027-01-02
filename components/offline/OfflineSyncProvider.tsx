"use client";

/**
 * Connects the offline outbox (lib/offline) to the app: one sync engine per
 * signed-in user, stored in that user's IndexedDB database, uploading through
 * the Convex client.
 *
 * `useOfflineSync()` gives features the outbox state and the record* calls.
 * `useConnectivity()` is the app's single answer to "can we reach the server":
 * the Convex socket, not navigator.onLine.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  useConvex,
  useConvexAuth,
  useConvexConnectionState,
} from "convex/react";
import { track } from "@vercel/analytics";
import { publicConfig } from "@/lib/config";
import { api } from "@/convex/_generated/api";
import { useUser } from "@/components/UserProvider";
import { OfflineDb, isIndexedDbAvailable } from "@/lib/offline/idb";
import { clearUserDeviceData } from "@/lib/offline/device-data";
import { SignOutDialog } from "./SignOutDialog";
import type {
  CreateOp,
  NewTrainerOp,
  OpResult,
  SolveTarget,
  SolveUpdates,
} from "@/lib/offline/outbox";
import { updateCachedHistory } from "@/lib/offline/cached-history";
import { RECOVERED_SESSION_NAME } from "@/lib/offline/sync-rules";
import { unsubscribeBrowser } from "@/lib/notifications/push-client";
import { logger } from "@/lib/logger";
import { useToast } from "@/components/ui/Toast";
import {
  SyncEngine,
  localLocks,
  type SyncLocks,
  type SyncState,
  type WireOp,
} from "@/lib/offline/sync-engine";

type NewSolve = Omit<CreateOp, "seq" | "kind" | "opId" | "createdAt">;

export interface OfflineSyncApi {
  /** False until the user's outbox has been read; changes wait for it. */
  ready: boolean;
  state: SyncState;
  recordCreate: (solve: NewSolve) => Promise<void>;
  recordUpdate: (target: SolveTarget, updates: SolveUpdates) => Promise<void>;
  recordDelete: (target: SolveTarget) => Promise<void>;
  recordDeletes: (targets: SolveTarget[]) => Promise<void>;
  /** Trainer practice: an introduction, an answer or a session summary. */
  recordTrainer: (op: NewTrainerOp) => Promise<void>;
  /** Takes back a trainer answer. */
  recordTrainerUndo: (clientReviewId: string) => Promise<void>;
  /** Small per-user values kept on this device (e.g. the offline trainer pack). */
  readCache: <T>(key: string) => Promise<T | undefined>;
  writeCache: (key: string, value: unknown) => Promise<void>;
  retryFailed: () => Promise<void>;
  discardFailed: () => Promise<void>;
  syncNow: () => void;
  /**
   * Signs out, clearing this account's data from the device. Asks first when
   * changes haven't synced yet.
   */
  signOut: () => void;
}

const EMPTY_STATE: SyncState = {
  ops: [],
  summary: { pending: 0, failed: 0, inflight: 0, oldestCreatedAt: null },
  status: "synced",
  connected: false,
  authenticated: false,
  lastSyncedAt: null,
  nextRetryAt: null,
  lastError: null,
  loaded: false,
};

const OfflineSyncContext = createContext<OfflineSyncApi | null>(null);

/** How long a first connection may take before the app calls itself offline. */
export const OFFLINE_GRACE_MS = 8_000;
/** How long a dropped connection may take to come back before it counts. */
export const DROP_GRACE_MS = 5_000;

/** While the network is down, how often to check whether it is back. */
const NETWORK_RECHECK_MS = 5_000;
/** Signing out waits no longer than this for push to stop. */
const PUSH_OFF_MS = 1_500;
/** Lets a phone switching networks settle before it counts as offline. */
const NETWORK_CHANGE_MS = 1_000;

/** `unknown` until the first check answers, a moment after the page opens. */
export type NetworkStatus = "unknown" | "up" | "down";

interface ConnectionStatus {
  network: NetworkStatus;
  offline: boolean;
  sessionEnded: boolean;
}

const ConnectionContext = createContext<ConnectionStatus>({
  network: "unknown",
  offline: false,
  sessionEnded: false,
});

/** True once `value` has been true for `ms` without a break. */
function useSettled(value: boolean, ms: number): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!value) return;
    const timer = window.setTimeout(() => setSettled(true), ms);
    return () => {
      window.clearTimeout(timer);
      setSettled(false);
    };
  }, [value, ms]);
  return value && settled;
}

/**
 * What to ask whether the network works. Our own site, except in development:
 * there it runs on this machine and answers without any network.
 */
function networkProbe(): { url: string; mode: RequestMode } {
  const configured = process.env.NEXT_PUBLIC_CONNECTIVITY_URL;
  if (configured) return { url: configured, mode: "same-origin" };
  const local = /^(localhost|127\.|\[::1\])/.test(window.location.hostname);
  return local
    ? { url: `${publicConfig.convexUrl}/version`, mode: "no-cors" }
    : { url: "/api/health", mode: "same-origin" };
}

/**
 * Whether the network works, by using it. A request fails at once without a
 * network, so this knows within moments of opening a page, where waiting for
 * the live connection takes seconds. Any answer at all counts as up. (The
 * service worker never answers these from its cache.)
 */
function useNetworkStatus(liveConnected: boolean): NetworkStatus {
  const [status, setStatus] = useState<NetworkStatus>("unknown");

  // Before the first paint: no flash of a page that can't load.
  useLayoutEffect(() => {
    if (navigator.onLine === false) setStatus("down");
  }, []);

  useEffect(() => {
    // The live connection working is proof enough.
    if (liveConnected) setStatus("up");
    let cancelled = false;
    let timer: number | undefined;
    const check = async () => {
      window.clearTimeout(timer);
      // onLine === false is reliable; true only means an interface is up.
      let down = navigator.onLine === false;
      if (!down) {
        try {
          const { url, mode } = networkProbe();
          await fetch(url, {
            mode,
            cache: "no-store",
            credentials: "omit",
            signal: AbortSignal.timeout(5_000),
          });
        } catch {
          down = true;
        }
      }
      if (cancelled) return;
      setStatus(down ? "down" : "up");
      if (down) timer = window.setTimeout(() => void check(), NETWORK_RECHECK_MS);
    };
    const onChange = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void check(), NETWORK_CHANGE_MS);
    };
    if (!liveConnected) void check();
    window.addEventListener("online", onChange);
    window.addEventListener("offline", onChange);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener("online", onChange);
      window.removeEventListener("offline", onChange);
    };
  }, [liveConnected]);

  return status;
}

/**
 * Decides "offline" and "signed out" once for the whole app, so every part of
 * it agrees however late it mounts. Phones and sleeping laptops drop the
 * connection for a second or two all the time: that is neither.
 */
function useConnectionStatus(signedInHere: boolean): ConnectionStatus {
  const { isWebSocketConnected: online, hasEverConnected } = useConvexConnectionState();
  const { isAuthenticated } = useConvexAuth();
  const network = useNetworkStatus(online);

  const neverConnected = useSettled(!online && !hasEverConnected, OFFLINE_GRACE_MS);
  const dropped = useSettled(!online && hasEverConnected, DROP_GRACE_MS);
  const offline = network === "down" || neverConnected || dropped;
  const sessionEnded = useSettled(online && signedInHere && !isAuthenticated, DROP_GRACE_MS);
  return useMemo(
    () => ({ network, offline, sessionEnded }),
    [network, offline, sessionEnded],
  );
}

/** Web Locks keep one tab uploading; without them, fall back to this tab. */
function browserLocks(userId: string): SyncLocks {
  if (typeof navigator === "undefined" || !navigator.locks) return localLocks();
  const name = `cubedev-outbox-${userId}`;
  return {
    // request() resolves with the callback's own result once it settles.
    write: <T,>(fn: () => Promise<T>) =>
      navigator.locks.request(`${name}:write`, fn) as unknown as Promise<T>,
    drain: (fn) =>
      navigator.locks.request(`${name}:drain`, { ifAvailable: true }, async (lock) => {
        if (!lock) return false;
        await fn();
        return true;
      }) as unknown as Promise<boolean>,
  };
}

/** Asks the browser not to evict offline data, once there is some to keep. */
async function requestPersistence() {
  try {
    if (!navigator.storage?.persist) return;
    if (await navigator.storage.persisted()) return;
    const granted = await navigator.storage.persist();
    track("storage_persisted", { granted });
  } catch {
    // Best effort: the outbox still works without it.
  }
}

export function OfflineSyncProvider({ children }: { children: ReactNode }) {
  const { user, signOut: endSession } = useUser();
  const userId = user?.convexId;
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const convex = useConvex();
  const { isAuthenticated } = useConvexAuth();
  const { isWebSocketConnected } = useConvexConnectionState();
  const connection = useConnectionStatus(Boolean(userId));
  const [engine, setEngine] = useState<SyncEngine | null>(null);
  const [db, setDb] = useState<OfflineDb | null>(null);
  const [state, setState] = useState<SyncState>(EMPTY_STATE);
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;

  // One engine per signed-in user; switching accounts swaps databases.
  useEffect(() => {
    if (!userId || !isIndexedDbAvailable()) {
      setEngine(null);
      setState(EMPTY_STATE);
      return;
    }

    let cancelled = false;
    let db: OfflineDb | null = null;
    let created: SyncEngine | null = null;
    const channel =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel(`cubedev-outbox-${userId}`)
        : null;

    void (async () => {
      try {
        db = await OfflineDb.open(userId);
      } catch (error) {
        console.error("Offline storage unavailable", error);
        return;
      }
      if (cancelled) {
        db.close();
        return;
      }
      const storage = db;
      created = new SyncEngine({
        storage: {
          readOps: () => storage.readOps(),
          writeOps: (previous, next) => storage.writeOps(previous, next),
        },
        // Ids are plain strings on this side of the wire, hence the casts.
        transport: async (ops: WireOp[], lane): Promise<OpResult[]> =>
          lane === "trainer"
            ? await convex.mutation(api.trainer.pushTrainerOps, {
                ops: ops as never,
                owner: userId,
              })
            : await convex.mutation(api.solveSync.pushSolveOps, {
                ops: ops as never,
                owner: userId,
              }),
        locks: browserLocks(userId),
        broadcast: () => channel?.postMessage("changed"),
        onAccepted: (ops) => updateCachedHistory(userId, ops),
        onEvent: (name, data) => {
          track(name, data as Record<string, string | number | boolean | null>);
          if (name === "sync_failed") console.warn(name, data);
          const stale = typeof data.stale === "number" ? data.stale : 0;
          if (name === "sync_drain" && stale > 0) {
            toastRef.current.info("Some practice wasn't counted", {
              description: `${stale} answer${stale === 1 ? " was" : "s were"} already practised on another device, so we kept that one.`,
            });
          }
          const recovered = typeof data.recovered === "number" ? data.recovered : 0;
          if (name === "sync_drain" && recovered > 0) {
            toastRef.current.info(
              `We kept ${recovered} solve${recovered === 1 ? "" : "s"} for you`,
              {
                description: `The session was deleted on another device, so ${recovered === 1 ? "it's" : "they're"} in "${RECOVERED_SESSION_NAME}".`,
                duration: 10_000,
              },
            );
          }
        },
      });
      created.subscribe(setState);
      setEngine(created);
      setDb(storage);
      await created.reload();
    })();

    if (channel) {
      channel.onmessage = () => void created?.reload();
    }

    return () => {
      cancelled = true;
      channel?.close();
      created?.dispose();
      db?.close();
      setEngine(null);
      setDb(null);
      setState(EMPTY_STATE);
    };
  }, [userId, convex]);

  useEffect(() => {
    engine?.setConnectivity({
      connected: isWebSocketConnected,
      authenticated: isAuthenticated,
    });
  }, [engine, isWebSocketConnected, isAuthenticated]);

  // Coming back to the tab or the network: try at once rather than waiting.
  useEffect(() => {
    if (!engine) return;
    const kick = () => {
      if (document.visibilityState === "visible") void engine.drain();
    };
    document.addEventListener("visibilitychange", kick);
    window.addEventListener("online", kick);
    return () => {
      document.removeEventListener("visibilitychange", kick);
      window.removeEventListener("online", kick);
    };
  }, [engine]);

  const recordCreate = useCallback(
    async (solve: NewSolve) => {
      if (!engine) throw new Error("Offline storage is not ready");
      await engine.recordCreate(solve);
      if (!isWebSocketConnected) void requestPersistence();
    },
    [engine, isWebSocketConnected],
  );

  const unsynced = state.summary.pending + state.summary.failed;

  const finishSignOut = useCallback(
    async (keepOutbox: boolean) => {
      setConfirmSignOut(false);
      const signedOutUser = userId;
      // While still signed in: this account's reminders must not keep coming
      // to a browser someone else may use next.
      const stopPush = unsubscribeBrowser()
        .then((endpoint) =>
          endpoint
            ? convex.mutation(api.pushNotifications.removeSubscription, { endpoint })
            : null,
        )
        .catch((error) => logger.warn("sign_out.push_failed", { error: String(error) }));
      await Promise.race([
        stopPush,
        new Promise((resolve) => window.setTimeout(resolve, PUSH_OFF_MS)),
      ]);
      endSession();
      if (signedOutUser) void clearUserDeviceData(signedOutUser, { keepOutbox });
    },
    [userId, endSession, convex],
  );

  const signOut = useCallback(() => {
    if (unsynced > 0) setConfirmSignOut(true);
    else void finishSignOut(false);
  }, [unsynced, finishSignOut]);

  const api_ = useMemo<OfflineSyncApi>(
    () => ({
      ready: engine !== null && state.loaded,
      state,
      recordCreate,
      recordUpdate: async (target, updates) => {
        if (!engine) throw new Error("Offline storage is not ready");
        await engine.recordUpdate(target, updates);
      },
      recordDelete: async (target) => {
        if (!engine) throw new Error("Offline storage is not ready");
        await engine.recordDelete(target);
      },
      recordDeletes: async (targets) => {
        if (!engine) throw new Error("Offline storage is not ready");
        await engine.recordDeletes(targets);
      },
      recordTrainer: async (op) => {
        if (!engine) throw new Error("Offline storage is not ready");
        await engine.recordTrainer(op);
      },
      recordTrainerUndo: async (clientReviewId) => {
        if (!engine) throw new Error("Offline storage is not ready");
        await engine.recordTrainerUndo(clientReviewId);
      },
      readCache: async <T,>(key: string) => (db ? await db.getMeta<T>(key) : undefined),
      writeCache: async (key, value) => {
        await db?.setMeta(key, value);
      },
      retryFailed: async () => engine?.retryFailed(),
      discardFailed: async () => engine?.discardFailed(),
      syncNow: () => void engine?.drain(),
      signOut,
    }),
    [engine, db, state, recordCreate, signOut],
  );

  return (
    <OfflineSyncContext.Provider value={api_}>
      <ConnectionContext.Provider value={connection}>{children}</ConnectionContext.Provider>
      <SignOutDialog
        open={confirmSignOut}
        unsynced={unsynced}
        connected={state.connected}
        onCancel={() => setConfirmSignOut(false)}
        onKeep={() => void finishSignOut(true)}
        onDelete={() => void finishSignOut(false)}
      />
    </OfflineSyncContext.Provider>
  );
}

const NOOP_API: OfflineSyncApi = {
  ready: false,
  state: EMPTY_STATE,
  recordCreate: async () => {
    throw new Error("OfflineSyncProvider is missing");
  },
  recordUpdate: async () => {
    throw new Error("OfflineSyncProvider is missing");
  },
  recordDelete: async () => {
    throw new Error("OfflineSyncProvider is missing");
  },
  recordDeletes: async () => {
    throw new Error("OfflineSyncProvider is missing");
  },
  recordTrainer: async () => {
    throw new Error("OfflineSyncProvider is missing");
  },
  recordTrainerUndo: async () => {
    throw new Error("OfflineSyncProvider is missing");
  },
  readCache: async () => undefined,
  writeCache: async () => {},
  retryFailed: async () => {},
  discardFailed: async () => {},
  syncNow: () => {},
  signOut: () => {},
};

export function useOfflineSync(): OfflineSyncApi {
  return useContext(OfflineSyncContext) ?? NOOP_API;
}

/** Sign-out that protects unsynced solves and clears this device's copy. */
export function useSignOut(): () => void {
  const context = useContext(OfflineSyncContext);
  const { signOut } = useUser();
  return context?.signOut ?? signOut;
}

/** Whether the network itself works, for pages without a live connection. */
export function useNetwork(): NetworkStatus {
  return useContext(ConnectionContext).network;
}

/**
 * True once offline is certain: the network is down, or the live connection
 * has been gone for a few seconds or never came up within a grace period. Use
 * it to disable controls; use <OfflineGate> for whole pages.
 */
export function useIsOffline(): boolean {
  return useContext(ConnectionContext).offline;
}

/** The server is reachable but the user has to sign in again. */
export function useSessionEnded(): boolean {
  return useContext(ConnectionContext).sessionEnded;
}

/**
 * Whether the user's own data can be loaded right now. False offline, while
 * connecting and after the session ends: show this device's copy meanwhile.
 */
export function useServerReady(): boolean {
  const { isWebSocketConnected } = useConvexConnectionState();
  const { isAuthenticated } = useConvexAuth();
  return isWebSocketConnected && isAuthenticated;
}

/**
 * Whether the server is reachable right now. `hasEverConnected` lets a page
 * tell "still connecting at startup" from "offline".
 */
export function useConnectivity() {
  const { isWebSocketConnected, hasEverConnected } = useConvexConnectionState();
  return { online: isWebSocketConnected, hasEverConnected };
}

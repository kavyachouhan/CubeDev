/**
 * Uploads the offline outbox (./outbox.ts) to the server.
 *
 * Framework-free: storage, transport and locks are injected, so the engine is
 * unit tested without a browser. In the app, components/offline wires it to
 * IndexedDB (./idb.ts), the Convex client and the Web Locks API.
 *
 * Guarantees:
 * - A change is stored locally before the caller's promise resolves, so a
 *   closed tab never loses it.
 * - Operations are sent oldest first, at most MAX_SYNC_BATCH at a time, and
 *   only while the Convex socket is connected and the user is signed in.
 *   The server's answer, not navigator.onLine, is what marks a change synced.
 * - A failed upload is retried with exponential backoff; an auth failure
 *   waits for the user to sign in again. Nothing is dropped automatically.
 * - Solves and trainer practice upload separately, so trouble with one never
 *   holds up the other. One operation the server can't process is singled out
 *   and kept as failed; everything behind it still uploads.
 * - Only one tab uploads at a time; every tab sees every change.
 */
import { MAX_SYNC_BATCH } from "./sync-rules";
import {
  addCreate,
  addDelete,
  addTrainerOp,
  addTrainerUndo,
  addUpdate,
  applyResults,
  backoffDelay,
  classifyError,
  laneOf,
  nextBatch,
  releaseInflight,
  retryFailed,
  summarize,
  toWire,
  type CreateOp,
  type OpResult,
  type OutboxOp,
  type OutboxSummary,
  type SolveTarget,
  type SolveUpdates,
  type NewTrainerOp,
  type SyncLane,
} from "./outbox";

export interface OutboxStorage {
  readOps(): Promise<OutboxOp[]>;
  writeOps(previous: OutboxOp[], next: OutboxOp[]): Promise<void>;
}

export type WireOp = ReturnType<typeof toWire>;
/**
 * Sends one lane's operations. Called with none to check that the server can
 * take that lane at all.
 */
export type SyncTransport = (ops: WireOp[], lane: SyncLane) => Promise<OpResult[]>;

export interface SyncLocks {
  /** Exclusive, across tabs: every read-modify-write of the outbox. */
  write<T>(fn: () => Promise<T>): Promise<T>;
  /** Exclusive, across tabs, without waiting: false if another tab has it. */
  drain(fn: () => Promise<void>): Promise<boolean>;
}

export type SyncStatus =
  /** Nothing to send, or everything sent. */
  | "synced"
  /** Changes are waiting and the server can't be reached. */
  | "offline"
  /** Uploading now. */
  | "syncing"
  /** Changes are waiting for the user to sign in again. */
  | "needs-auth"
  /** The last upload failed; retrying after a delay. */
  | "retrying";

export interface SyncState {
  ops: OutboxOp[];
  summary: OutboxSummary;
  status: SyncStatus;
  connected: boolean;
  authenticated: boolean;
  lastSyncedAt: number | null;
  nextRetryAt: number | null;
  lastError: string | null;
  /** False until the outbox has been read from storage. */
  loaded: boolean;
}

export interface SyncEngineOptions {
  storage: OutboxStorage;
  transport: SyncTransport;
  locks?: SyncLocks;
  /** Tell other tabs the outbox changed. */
  broadcast?: () => void;
  now?: () => number;
  random?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  onEvent?: (name: string, data: Record<string, unknown>) => void;
  /** Changes the server now has, just before they leave the outbox. */
  onAccepted?: (ops: OutboxOp[]) => void;
}

/** Locks for a single tab, or a test. */
export function localLocks(): SyncLocks {
  let writeChain: Promise<unknown> = Promise.resolve();
  let draining = false;
  return {
    write(fn) {
      const run = writeChain.then(fn, fn);
      writeChain = run.catch(() => undefined);
      return run;
    },
    async drain(fn) {
      if (draining) return false;
      draining = true;
      try {
        await fn();
        return true;
      } finally {
        draining = false;
      }
    },
  };
}

type Listener = (state: SyncState) => void;

/** After an auth failure, how long before checking whether it cleared. */
export const AUTH_RECHECK_MS = 60_000;

/** While another tab uploads, how soon to check that it took our changes too. */
export const LOCK_RECHECK_MS = 3_000;

/** Server failures in a row before looking for one operation to blame. */
export const ISOLATE_AFTER_FAILURES = 3;

const LANES: readonly SyncLane[] = ["solves", "trainer"];

export class SyncEngine {
  private ops: OutboxOp[] = [];
  private loaded = false;
  private connected = false;
  private authenticated = false;
  private draining = false;
  /** Failures in a row, per lane. */
  private readonly attempts: Record<SyncLane, number> = { solves: 0, trainer: 0 };
  /** Lanes waiting out a backoff. */
  private readonly blocked = new Set<SyncLane>();
  /** Batch size per lane: shrinks to find a bad operation, then recovers. */
  private readonly batchSize: Record<SyncLane, number> = {
    solves: MAX_SYNC_BATCH,
    trainer: MAX_SYNC_BATCH,
  };
  private lockHandle: unknown = null;
  private retryHandle: unknown = null;
  private nextRetryAt: number | null = null;
  private lastSyncedAt: number | null = null;
  private lastError: string | null = null;
  private authBlocked = false;
  private disposed = false;
  private readonly listeners = new Set<Listener>();
  private readonly locks: SyncLocks;
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;
  private state: SyncState;

  constructor(private readonly options: SyncEngineOptions) {
    this.locks = options.locks ?? localLocks();
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
    this.setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer =
      options.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    this.state = this.buildState();
  }

  /* --------------------------------------------------------- state */

  getState(): SyncState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private status(): SyncStatus {
    const summary = summarize(this.ops);
    // Changes held back behind a refused solve are part of that failure.
    const waiting = summary.inflight > 0 || nextBatch(this.ops, 1).length > 0;
    if (this.draining && this.connected) return "syncing";
    if (!waiting) return "synced";
    if (!this.connected) return "offline";
    if (!this.authenticated || this.authBlocked) return "needs-auth";
    if (this.nextRetryAt !== null) return "retrying";
    return "syncing";
  }

  private buildState(): SyncState {
    return {
      ops: this.ops,
      summary: summarize(this.ops),
      status: this.status(),
      connected: this.connected,
      authenticated: this.authenticated,
      lastSyncedAt: this.lastSyncedAt,
      nextRetryAt: this.nextRetryAt,
      lastError: this.lastError,
      loaded: this.loaded,
    };
  }

  private emit() {
    this.state = this.buildState();
    for (const listener of this.listeners) listener(this.state);
  }

  private event(name: string, data: Record<string, unknown> = {}) {
    this.options.onEvent?.(name, data);
  }

  /* ------------------------------------------------------- storage */

  /** Reads the outbox from storage, e.g. after another tab changed it. */
  async reload(): Promise<void> {
    const ops = await this.options.storage.readOps();
    if (this.disposed) return;
    const firstLoad = !this.loaded;
    this.ops = ops;
    this.loaded = true;
    if (firstLoad && ops.length > 0) {
      this.event("outbox_size_on_start", { ops: ops.length });
    }
    this.emit();
    if (firstLoad) void this.drain();
  }

  /**
   * Applies `change` to the freshest stored outbox and stores the result
   * before resolving.
   */
  private async mutate(change: (ops: OutboxOp[]) => OutboxOp[]): Promise<void> {
    await this.locks.write(async () => {
      const previous = await this.options.storage.readOps();
      const next = change(previous);
      if (next !== previous) await this.options.storage.writeOps(previous, next);
      this.ops = next;
      this.loaded = true;
    });
    this.options.broadcast?.();
    this.emit();
  }

  /* ------------------------------------------------------- changes */

  async recordCreate(
    create: Omit<CreateOp, "seq" | "kind" | "opId" | "createdAt">,
  ): Promise<void> {
    await this.mutate((ops) => addCreate(ops, create, this.now()));
    void this.drain();
  }

  async recordUpdate(target: SolveTarget, updates: SolveUpdates): Promise<void> {
    await this.mutate((ops) => addUpdate(ops, target, updates, this.now()));
    void this.drain();
  }

  async recordDelete(target: SolveTarget): Promise<void> {
    await this.mutate((ops) => addDelete(ops, target, this.now()));
    void this.drain();
  }

  /** Deletes many solves in one stored change (e.g. clearing a session). */
  async recordDeletes(targets: SolveTarget[]): Promise<void> {
    if (targets.length === 0) return;
    await this.mutate((ops) =>
      targets.reduce((acc, target) => addDelete(acc, target, this.now()), ops),
    );
    void this.drain();
  }

  /** Queues trainer practice (an introduction, an answer, a session summary). */
  async recordTrainer(op: NewTrainerOp): Promise<void> {
    await this.mutate((ops) => addTrainerOp(ops, op, this.now()));
    void this.drain();
  }

  /** Takes back a trainer answer (forgotten if it was never sent). */
  async recordTrainerUndo(clientReviewId: string): Promise<void> {
    await this.mutate((ops) => addTrainerUndo(ops, clientReviewId, this.now()));
    void this.drain();
  }

  /** Puts refused changes back in the queue and tries again now. */
  async retryFailed(): Promise<void> {
    await this.mutate(retryFailed);
    this.resetBackoff();
    void this.drain();
  }

  /** Throws away refused changes, after the user has chosen to. */
  async discardFailed(): Promise<void> {
    await this.mutate((ops) => ops.filter((op) => !op.failed));
  }

  /* --------------------------------------------------- connectivity */

  setConnectivity(next: { connected: boolean; authenticated: boolean }) {
    const reconnected = next.connected && !this.connected;
    const signedIn = next.authenticated && !this.authenticated;
    this.connected = next.connected;
    this.authenticated = next.authenticated;
    if (signedIn) this.authBlocked = false;
    if (reconnected || signedIn) {
      // Fresh conditions: retry at once rather than waiting out a backoff.
      this.resetBackoff();
    }
    this.emit();
    if (reconnected || signedIn) void this.drain();
  }

  private canSync() {
    return (
      !this.disposed &&
      this.loaded &&
      this.connected &&
      this.authenticated &&
      !this.authBlocked
    );
  }

  private cancelRetry() {
    if (this.retryHandle !== null) this.clearTimer(this.retryHandle);
    this.retryHandle = null;
    this.nextRetryAt = null;
    this.blocked.clear();
  }

  private resetBackoff() {
    this.cancelRetry();
    for (const lane of LANES) this.attempts[lane] = 0;
  }

  private scheduleRetry(lane: SyncLane) {
    if (this.retryHandle !== null) this.clearTimer(this.retryHandle);
    this.blocked.add(lane);
    const delay = backoffDelay(this.attempts[lane] - 1, this.random);
    this.nextRetryAt = this.now() + delay;
    this.retryHandle = this.setTimer(() => {
      this.cancelRetry();
      void this.drain();
    }, delay);
  }

  /** The lane to upload from next: the one with the oldest sendable change. */
  private nextLane(ops: OutboxOp[]): SyncLane | null {
    const heads = LANES.filter((lane) => !this.blocked.has(lane)).flatMap((lane) =>
      nextBatch(ops, 1, lane),
    );
    if (heads.length === 0) return null;
    return laneOf(heads.reduce((a, b) => (a.seq <= b.seq ? a : b)));
  }

  /** Whether an upload could do anything now (operations left in flight included). */
  private hasWork(): boolean {
    return (
      this.nextLane(this.ops) !== null ||
      this.ops.some((op) => op.inflight && !this.blocked.has(laneOf(op)))
    );
  }

  /* ---------------------------------------------------------- upload */

  /** Uploads everything that can be uploaded now. Safe to call any time. */
  async drain(): Promise<void> {
    if (this.draining || !this.canSync() || !this.hasWork()) return;

    this.draining = true;
    this.emit();
    let hadLock = false;
    try {
      hadLock = await this.locks.drain(async () => {
        // This tab now owns uploading. Anything still marked in flight was
        // sent by a tab that closed before hearing back: send it again (the
        // server ignores repeats).
        await this.mutate((ops) =>
          ops.some((op) => op.inflight) ? releaseInflight(ops) : ops,
        );
        await this.uploadAll();
      });
    } catch (error) {
      // This device's storage failed mid-upload. Nothing is lost: what was
      // sent is still marked so, and repeats are ignored.
      hadLock = true;
      this.lastError = error instanceof Error ? error.message : String(error);
      this.event("sync_failed", { kind: "storage" });
      for (const lane of LANES) {
        this.attempts[lane]++;
        this.scheduleRetry(lane);
      }
    } finally {
      this.draining = false;
      this.emit();
    }

    if (!this.canSync() || !this.hasWork()) return;
    if (hadLock) {
      // Recorded just as the upload was finishing.
      void this.drain();
    } else if (this.lockHandle === null) {
      // Another tab is uploading. It normally takes these too, but it may
      // have been finishing, or be about to close.
      this.lockHandle = this.setTimer(() => {
        this.lockHandle = null;
        void this.reload().then(
          () => this.drain(),
          () => undefined,
        );
      }, LOCK_RECHECK_MS);
    }
  }

  private async uploadAll() {
    while (this.canSync()) {
      let batch: OutboxOp[] = [];
      let lane: SyncLane = "solves";
      await this.mutate((ops) => {
        const next = this.nextLane(ops);
        if (next === null) return ops;
        lane = next;
        batch = nextBatch(ops, this.batchSize[lane], lane);
        const sending = new Set(batch.map((op) => op.opId));
        return ops.map((op) => (sending.has(op.opId) ? { ...op, inflight: true } : op));
      });
      if (batch.length === 0) return;

      const sentIds = new Set(batch.map((op) => op.opId));
      const started = this.now();
      let results: OpResult[];
      try {
        results = await this.options.transport(batch.map(toWire), lane);
      } catch (error) {
        await this.mutate((ops) => releaseInflight(ops, sentIds));
        if (!(await this.handleFailure(error, batch, lane))) return;
        continue;
      }

      await this.settle(batch, results);
      // While narrowing down a bad operation, the parts around it succeed:
      // that is progress, not proof that the trouble is over.
      if (this.batchSize[lane] === MAX_SYNC_BATCH) this.attempts[lane] = 0;
      this.batchSize[lane] = Math.min(MAX_SYNC_BATCH, this.batchSize[lane] * 2);
      this.lastError = null;
      this.lastSyncedAt = this.now();
      const count = (status: OpResult["status"]) =>
        results.filter((r) => r.status === status).length;
      this.event("sync_drain", {
        ops: batch.length,
        rejected: count("rejected"),
        stale: count("stale"),
        recovered: count("recovered"),
        durationMs: this.now() - started,
        oldestAgeMs: started - Math.min(...batch.map((op) => op.createdAt)),
      });
    }
  }

  /** Records the server's answers for a batch. */
  private async settle(batch: OutboxOp[], results: OpResult[]) {
    const sentIds = new Set(batch.map((op) => op.opId));
    const statusOf = new Map(results.map((r) => [r.opId, r.status]));
    const accepted = batch.filter((op) => {
      const status = statusOf.get(op.opId);
      return (
        status === "applied" ||
        status === "duplicate" ||
        (status === "gone" && op.kind === "delete")
      );
    });
    // Before they leave the outbox, so a solve is never in neither place.
    if (accepted.length > 0) this.options.onAccepted?.(accepted);
    await this.mutate((ops) =>
      releaseInflight(applyResults(ops, results, this.now()), sentIds),
    );
  }

  /**
   * Reacts to a failed batch: backs its lane off, or starts looking for one
   * operation at fault. True to carry on with whatever can still upload.
   */
  private async handleFailure(
    error: unknown,
    batch: OutboxOp[],
    lane: SyncLane,
  ): Promise<boolean> {
    const kind = classifyError(error);
    this.lastError = error instanceof Error ? error.message : String(error);
    this.event("sync_failed", { kind, lane, attempt: this.attempts[lane] });
    if (kind === "auth") {
      this.waitForAuth();
      return false;
    }

    this.attempts[lane]++;
    if (this.attempts[lane] >= ISOLATE_AFTER_FAILURES) {
      if (batch.length > 1) {
        // Halve the batch until the operation at fault is alone.
        this.batchSize[lane] = Math.floor(batch.length / 2);
        return true;
      }
      if (await this.laneIsHealthy(lane)) {
        // The server is fine and still can't take this one: set it aside.
        // (During an outage this check fails too, and nothing is blamed.)
        await this.settle(batch, [
          {
            opId: batch[0].opId,
            status: "rejected",
            reason: "CubeDev couldn't save this change.",
          },
        ]);
        this.attempts[lane] = 0;
        this.batchSize[lane] = MAX_SYNC_BATCH;
        this.event("sync_isolated", { lane, op: batch[0].kind });
        return true;
      }
    }
    this.scheduleRetry(lane);
    this.emit();
    return true;
  }

  private async laneIsHealthy(lane: SyncLane): Promise<boolean> {
    try {
      await this.options.transport([], lane);
      return true;
    } catch {
      return false;
    }
  }

  private waitForAuth() {
    // Retrying cannot help until the user signs in again, which clears
    // this at once. Check again now and then in case the session was
    // refreshed without a sign-in (e.g. the Convex token was renewed).
    this.authBlocked = true;
    this.cancelRetry();
    this.retryHandle = this.setTimer(() => {
      this.retryHandle = null;
      this.authBlocked = false;
      this.emit();
      void this.drain();
    }, AUTH_RECHECK_MS);
    this.emit();
  }

  dispose() {
    this.disposed = true;
    this.cancelRetry();
    if (this.lockHandle !== null) this.clearTimer(this.lockHandle);
    this.listeners.clear();
  }
}

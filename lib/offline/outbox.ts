/**
 * The timer's offline outbox: pure data and rules, no storage or network.
 *
 * Every change to a solve becomes an operation here before anything is sent.
 * Operations are uploaded in order by the sync engine (./sync-engine.ts) to
 * convex/solveSync.ts, which applies each one at most once.
 *
 * Before an operation is sent it can still be folded into an earlier one:
 * a penalty on a solve that has not been uploaded yet edits its pending
 * create, and deleting such a solve simply removes it. Operations that are on
 * their way, or that the server may already have (`sent`), are never changed.
 */
import type { MbldResult, Penalty } from "../cubing/penalty";
import type { TrainerDay } from "../algorithms/day";
import type { PracticeMode } from "../algorithms/queue";
import type { Rating } from "../algorithms/srs";
import { SYNC_AUTH_ERROR } from "./sync-rules";

export type TimerMode = "normal" | "manual" | "stackmat";

/** How a solve is addressed: by the id the client gave it, or the server's. */
export interface SolveTarget {
  clientSolveId?: string;
  solveId?: string;
}

export interface SolveFields {
  event: string;
  scramble: string;
  time: number;
  penalty: Penalty;
  inspectionPenalty?: Penalty;
  mbld?: MbldResult;
  comment?: string;
  tags?: string[];
  splits?: Array<{ phase: string; time: number }>;
  splitMethod?: string;
  timerMode?: TimerMode;
}

export interface SolveUpdates {
  time?: number;
  penalty?: Penalty;
  inspectionPenalty?: Penalty;
  comment?: string;
  tags?: string[];
}

interface OpBase {
  opId: string;
  /** Upload order. */
  seq: number;
  createdAt: number;
  /** Sent and awaiting an answer: never folded into or removed locally. */
  inflight?: boolean;
  /**
   * Sent at least once without a definite answer, so the server may already
   * have it. Such an operation is resent as it was: folding a change into it
   * would be lost if the server ignores the repeat.
   */
  sent?: boolean;
  /** The server refused it. Kept, so nothing is lost, until the user acts. */
  failed?: { reason: string; at: number };
}

export interface CreateOp extends OpBase, SolveFields {
  kind: "create";
  clientSolveId: string;
  /** Server id of the session the solve belongs to. */
  sessionId: string;
  solvedAt: number;
}

export interface UpdateOp extends OpBase, SolveUpdates {
  kind: "update";
  target: SolveTarget;
}

export interface DeleteOp extends OpBase {
  kind: "delete";
  target: SolveTarget;
}

/* Algorithm Trainer practice (convex/trainer.ts pushTrainerOps) */

/** A catalogue case or one of the user's own algorithms (ids as strings). */
export type TrainerRef =
  | { kind: "case"; caseId: string }
  | { kind: "custom"; customSetId: string; algorithmId: string };

/** The trainer's key for an algorithm, as in convex/trainerModel refKey. */
export function trainerRefKey(ref: TrainerRef): string {
  return ref.kind === "case" ? `case:${ref.caseId}` : `custom:${ref.algorithmId}`;
}

export interface TrainerStartOp extends OpBase {
  kind: "trainer.start";
  ref: TrainerRef;
  day: TrainerDay;
  /** When it happened: the server schedules from this moment. */
  at: number;
}

export interface TrainerReviewOp extends OpBase {
  kind: "trainer.review";
  ref: TrainerRef;
  rating: Rating;
  mode: PracticeMode;
  recallMs?: number;
  clientReviewId: string;
  expectedReviewCount: number;
  day: TrainerDay;
  at: number;
}

export interface TrainerUndoOp extends OpBase {
  kind: "trainer.undo";
  clientReviewId: string;
}

export interface TrainerSessionOp extends OpBase {
  kind: "trainer.session";
  mode: PracticeMode;
  casesReviewed: number;
  averageRecallMs?: number;
  accuracyRate: number;
  durationMs: number;
  at: number;
}

export type TrainerOp = TrainerStartOp | TrainerReviewOp | TrainerUndoOp | TrainerSessionOp;
export type SolveOp = CreateOp | UpdateOp | DeleteOp;
export type OutboxOp = SolveOp | TrainerOp;

export function isTrainerOp(op: OutboxOp): op is TrainerOp {
  return op.kind.startsWith("trainer.");
}

export type OpResultStatus =
  | "applied"
  | "duplicate"
  | "recovered"
  | "gone"
  /** Overtaken by a change on another device; not counted. */
  | "stale"
  | "rejected";

export interface OpResult {
  opId: string;
  status: OpResultStatus;
  solveId?: string;
  reason?: string;
}

/* ------------------------------------------------------------------ ids */

/** A random id the server accepts (see sync-rules isValidClientId). */
export function newClientId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 20);
}

/**
 * The id a solve with a client id carries in timer history. It is the same
 * before and after upload, so a selection, the "last solve" shortcuts and
 * React keys survive the moment a solve syncs.
 */
export const CLIENT_SOLVE_PREFIX = "c:";

export function clientSolveKey(clientSolveId: string): string {
  return `${CLIENT_SOLVE_PREFIX}${clientSolveId}`;
}

export function isClientSolveKey(id: string): boolean {
  return id.startsWith(CLIENT_SOLVE_PREFIX);
}

/** The target for a solve shown in history, synced or not. */
export function targetFor(solve: { id: string; clientSolveId?: string }): SolveTarget {
  if (solve.clientSolveId) return { clientSolveId: solve.clientSolveId };
  if (isClientSolveKey(solve.id)) {
    return { clientSolveId: solve.id.slice(CLIENT_SOLVE_PREFIX.length) };
  }
  return { solveId: solve.id };
}

function sameTarget(a: SolveTarget, b: SolveTarget): boolean {
  if (a.clientSolveId && b.clientSolveId) return a.clientSolveId === b.clientSolveId;
  if (a.solveId && b.solveId) return a.solveId === b.solveId;
  return false;
}

function opTargets(op: OutboxOp, target: SolveTarget): boolean {
  if (isTrainerOp(op)) return false;
  if (op.kind === "create") {
    return target.clientSolveId !== undefined && op.clientSolveId === target.clientSolveId;
  }
  return sameTarget(op.target, target);
}

/* ------------------------------------------------------------ folding */

/** The server certainly doesn't have this operation: it can still change. */
function isUnsent(op: OutboxOp): boolean {
  return !op.inflight && !op.sent;
}

function nextSeq(ops: OutboxOp[]): number {
  return ops.reduce((max, op) => Math.max(max, op.seq), 0) + 1;
}

/** Fields that are present, so a merge never writes `undefined` over a value. */
function defined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as Partial<T>;
}

export function addCreate(
  ops: OutboxOp[],
  create: Omit<CreateOp, "seq" | "kind" | "opId" | "createdAt">,
  now = Date.now(),
): OutboxOp[] {
  return [
    ...ops,
    {
      ...create,
      kind: "create",
      opId: newClientId(),
      seq: nextSeq(ops),
      createdAt: now,
    },
  ];
}

/**
 * Records an edit. It edits the solve's pending create, or its pending edit,
 * when one can still be changed; otherwise it queues a new edit.
 */
export function addUpdate(
  ops: OutboxOp[],
  target: SolveTarget,
  updates: SolveUpdates,
  now = Date.now(),
): OutboxOp[] {
  const changes = defined(updates);
  const index = ops.findIndex(
    (op) =>
      isUnsent(op) &&
      (op.kind === "create" || op.kind === "update") &&
      opTargets(op, target),
  );
  if (index !== -1) {
    // A failed op is being edited by the user: give it another chance.
    return ops.map((op, i) =>
      i === index ? ({ ...op, ...changes, failed: undefined } as OutboxOp) : op,
    );
  }
  return [
    ...ops,
    {
      kind: "update",
      target,
      ...changes,
      opId: newClientId(),
      seq: nextSeq(ops),
      createdAt: now,
    },
  ];
}

/**
 * Records a delete. A solve the server has never seen is simply forgotten;
 * otherwise any unsent edits are dropped and a delete is queued.
 */
export function addDelete(
  ops: OutboxOp[],
  target: SolveTarget,
  now = Date.now(),
): OutboxOp[] {
  const unsentCreate = ops.some(
    (op) => op.kind === "create" && isUnsent(op) && opTargets(op, target),
  );
  const sentCreate = ops.some(
    (op) => op.kind === "create" && !isUnsent(op) && opTargets(op, target),
  );
  const remaining = ops.filter((op) => !isUnsent(op) || !opTargets(op, target));
  if (unsentCreate && !sentCreate) return remaining;
  return [
    ...remaining,
    {
      kind: "delete",
      target,
      opId: newClientId(),
      seq: nextSeq(remaining),
      createdAt: now,
    },
  ];
}

/** Queues a piece of trainer practice. */
export function addTrainerOp(
  ops: OutboxOp[],
  op: NewTrainerOp,
  now = Date.now(),
): OutboxOp[] {
  return [
    ...ops,
    { ...op, opId: newClientId(), seq: nextSeq(ops), createdAt: now } as OutboxOp,
  ];
}

/**
 * Takes back an answer. One that was never sent is simply forgotten;
 * otherwise the server is asked to undo it.
 */
export function addTrainerUndo(
  ops: OutboxOp[],
  clientReviewId: string,
  now = Date.now(),
): OutboxOp[] {
  const unsent = ops.find(
    (op) =>
      op.kind === "trainer.review" && op.clientReviewId === clientReviewId && isUnsent(op),
  );
  if (unsent) return ops.filter((op) => op !== unsent);
  return addTrainerOp(ops, { kind: "trainer.undo", clientReviewId }, now);
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** A trainer operation as a caller describes it, before it is queued. */
export type NewTrainerOp = DistributiveOmit<TrainerOp, "seq" | "opId" | "createdAt">;

/* ------------------------------------------------------------- upload */

/** Solves and trainer practice upload through separate mutations. */
export type SyncLane = "solves" | "trainer";

export function laneOf(op: OutboxOp): SyncLane {
  return isTrainerOp(op) ? "trainer" : "solves";
}

/**
 * Operations to send next: the oldest ones not failed and not in flight, all
 * from one lane, so a batch is one transaction that lands or fails as a whole.
 * A change to a solve whose own upload was refused waits with it: sent alone,
 * the server would answer that the solve doesn't exist and the change is lost.
 */
export function nextBatch(ops: OutboxOp[], max: number, lane?: SyncLane): OutboxOp[] {
  const refused = ops.filter((op): op is CreateOp => op.kind === "create" && !!op.failed);
  const waiting = [...ops]
    .sort((a, b) => a.seq - b.seq)
    .filter((op) => !op.failed && !op.inflight)
    .filter((op) => !refused.some((r) => opTargets(op, { clientSolveId: r.clientSolveId })));
  const chosen = lane ?? (waiting[0] && laneOf(waiting[0]));
  return waiting.filter((op) => laneOf(op) === chosen).slice(0, max);
}

/** The outbox after the server answered for `sent`. */
export function applyResults(
  ops: OutboxOp[],
  results: OpResult[],
  now = Date.now(),
): OutboxOp[] {
  const byId = new Map(results.map((r) => [r.opId, r]));
  return ops.flatMap((op) => {
    const result = byId.get(op.opId);
    if (!result) return [op];
    if (result.status === "rejected") {
      return [
        {
          ...op,
          inflight: false,
          // A definite "no": the server doesn't have it, so it can be edited.
          sent: false,
          failed: { reason: result.reason ?? "Rejected by the server", at: now },
        },
      ];
    }
    return [];
  });
}

/** Clears `inflight` on ops that were sent but never answered; they stay `sent`. */
export function releaseInflight(ops: OutboxOp[], opIds?: Set<string>): OutboxOp[] {
  return ops.map((op) =>
    op.inflight && (!opIds || opIds.has(op.opId))
      ? { ...op, inflight: false, sent: true }
      : op,
  );
}

/** Puts failed ops back in the queue. */
export function retryFailed(ops: OutboxOp[]): OutboxOp[] {
  return ops.map((op) => (op.failed ? { ...op, failed: undefined } : op));
}

/** Wire format for convex/solveSync.ts: local bookkeeping stripped. */
export function toWire(op: OutboxOp) {
  const { seq: _seq, createdAt: _c, inflight: _i, sent: _s, failed: _f, ...wire } = op;
  return wire;
}

/* ------------------------------------------------------------- errors */

export type SyncErrorKind = "auth" | "transient";

/**
 * A whole upload failed. Auth problems wait for the user to sign in again;
 * anything else is retried with backoff. Production Convex hides the text of
 * plain errors, so the code in a ConvexError's data is what counts there.
 */
export function classifyError(error: unknown): SyncErrorKind {
  const data = (error as { data?: unknown } | null)?.data;
  if ((data as { code?: unknown } | null | undefined)?.code === SYNC_AUTH_ERROR) {
    return "auth";
  }
  const message = error instanceof Error ? error.message : String(error);
  return /not authenticated|not authorized|unauthenticated/i.test(message)
    ? "auth"
    : "transient";
}

export const BACKOFF_BASE_MS = 1000;
export const BACKOFF_CAP_MS = 5 * 60 * 1000;

/** Delay before retry `attempt` (0-based): exponential with full jitter. */
export function backoffDelay(attempt: number, random = Math.random): number {
  const ceiling = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** attempt);
  return Math.round(random() * ceiling);
}

/* ------------------------------------------------------------ queries */

export interface OutboxSummary {
  pending: number;
  failed: number;
  inflight: number;
  oldestCreatedAt: number | null;
}

export function summarize(ops: OutboxOp[]): OutboxSummary {
  let failed = 0;
  let inflight = 0;
  let oldest: number | null = null;
  for (const op of ops) {
    if (op.failed) failed++;
    if (op.inflight) inflight++;
    oldest = oldest === null ? op.createdAt : Math.min(oldest, op.createdAt);
  }
  return { pending: ops.length - failed, failed, inflight, oldestCreatedAt: oldest };
}

export type PendingSolveState = "pending" | "syncing" | "failed";

/** Solves the server has not stored yet, for showing in history and stats. */
export function pendingCreates(ops: OutboxOp[]): Array<CreateOp & { state: PendingSolveState }> {
  return ops
    .filter((op): op is CreateOp => op.kind === "create")
    .map((op) => ({
      ...op,
      state: op.failed ? "failed" : op.inflight ? "syncing" : "pending",
    }));
}

/** Targets with an unsent delete, so they can be hidden right away. */
export function pendingDeletes(ops: OutboxOp[]): SolveTarget[] {
  return ops.filter((op): op is DeleteOp => op.kind === "delete").map((op) => op.target);
}

/** Unsent edits by target, so history shows the edited values right away. */
export function pendingUpdates(ops: OutboxOp[]): UpdateOp[] {
  return ops.filter((op): op is UpdateOp => op.kind === "update");
}

export function matchesTarget(
  solve: { id: string; clientSolveId?: string },
  target: SolveTarget,
): boolean {
  if (target.clientSolveId && solve.clientSolveId === target.clientSolveId) return true;
  if (target.solveId && solve.id === target.solveId) return true;
  return false;
}

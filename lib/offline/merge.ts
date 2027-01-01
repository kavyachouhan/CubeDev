/**
 * What the timer and statistics show: the solves the server has, with the
 * changes still waiting in the outbox applied on top.
 *
 * Pure, so the timer page and the statistics page compute the same view.
 */
import { solveFinalTime } from "../cubing/penalty";
import type { TimerRecord } from "../stats-utils";
import {
  clientSolveKey,
  matchesTarget,
  pendingCreates,
  pendingDeletes,
  pendingUpdates,
  type CreateOp,
  type OutboxOp,
  type PendingSolveState,
  type UpdateOp,
} from "./outbox";

/** The history id for a database row: stable across the moment it syncs. */
export function recordIdFor(row: { _id: string; clientSolveId?: string }): string {
  return row.clientSolveId ? clientSolveKey(row.clientSolveId) : row._id;
}

/** A solve in history, by its id: a client key or a database id. */
export function findSolve<T extends TimerRecord>(
  solves: readonly T[],
  id: string,
): T | undefined {
  return solves.find((s) => s.id === id || s.serverId === id);
}

function applyUpdates(record: TimerRecord, updates: UpdateOp[]): TimerRecord {
  let next = record;
  for (const update of updates) {
    next = {
      ...next,
      ...(update.time !== undefined && { time: update.time }),
      ...(update.penalty !== undefined && { penalty: update.penalty }),
      ...(update.inspectionPenalty !== undefined && {
        inspectionPenalty: update.inspectionPenalty,
      }),
      ...(update.comment !== undefined && { notes: update.comment }),
      ...(update.tags !== undefined && { tags: update.tags }),
    };
  }
  return {
    ...next,
    finalTime: solveFinalTime({
      time: next.time,
      penalty: next.penalty,
      inspectionPenalty: next.inspectionPenalty,
      mbld: next.mbld,
    }),
    syncState: next.syncState ?? syncStateOf(updates),
  };
}

function syncStateOf(ops: Array<OutboxOp>): PendingSolveState {
  if (ops.some((op) => op.failed)) return "failed";
  if (ops.some((op) => op.inflight)) return "syncing";
  return "pending";
}

/** A solve that exists only in the outbox, as a history record. */
export function createToRecord(
  op: CreateOp & { state: PendingSolveState },
): TimerRecord {
  return {
    id: clientSolveKey(op.clientSolveId),
    clientSolveId: op.clientSolveId,
    time: op.time,
    timestamp: new Date(op.solvedAt),
    scramble: op.scramble,
    penalty: op.penalty,
    inspectionPenalty: op.inspectionPenalty,
    mbld: op.mbld,
    finalTime: solveFinalTime(op),
    event: op.event,
    sessionId: op.sessionId,
    notes: op.comment,
    tags: op.tags,
    splits: op.splits,
    splitMethod: op.splitMethod,
    timerMode: op.timerMode,
    syncState: op.state,
  };
}

export interface MergeOptions {
  /** Only pending solves recorded into this session. */
  sessionId?: string;
}

/**
 * `base` (server rows, or their cached copy) with the outbox applied:
 * pending deletes hidden, pending edits shown, pending solves added.
 * Order is not changed; callers sort.
 */
export function mergePending(
  base: readonly TimerRecord[],
  ops: readonly OutboxOp[],
  options: MergeOptions = {},
): TimerRecord[] {
  if (ops.length === 0) return base as TimerRecord[];

  const deletes = pendingDeletes([...ops]);
  const updates = pendingUpdates([...ops]);
  const present = new Set<string>();
  const merged: TimerRecord[] = [];

  const overlay = (record: TimerRecord) => {
    if (deletes.some((target) => matchesTarget(record, target))) return;
    const own = updates.filter((u) => matchesTarget(record, u.target));
    merged.push(own.length > 0 ? applyUpdates(record, own) : record);
  };

  for (const record of base) {
    if (record.clientSolveId) present.add(record.clientSolveId);
    overlay(record);
  }
  for (const create of pendingCreates([...ops])) {
    // Already stored and the server's copy has arrived: show that one.
    if (present.has(create.clientSolveId)) continue;
    if (options.sessionId !== undefined && create.sessionId !== options.sessionId) {
      continue;
    }
    overlay(createToRecord(create));
  }
  return merged;
}

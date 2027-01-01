/**
 * Keeps the timer's cached history in step with what has synced.
 *
 * The timer writes its cache only while its page is open. Changes can finish
 * uploading from any page, and leave the outbox when they do; without this
 * they would be missing from the timer the next time it opens offline.
 */
import { reviveSolve } from "../cubing/solve-io";
import type { TimerRecord } from "../stats-utils";
import { mergePending } from "./merge";
import type { OutboxOp } from "./outbox";

/** The most solves kept in the cache: what the timer loads from the server. */
export const MAX_CACHED_SOLVES = 500;

export function timerHistoryKey(userId: string): string {
  return `cubelab-timer-cache-${userId}-history`;
}

/** `history` with changes the server has accepted applied, newest first. */
export function applySyncedOps(
  history: readonly TimerRecord[],
  accepted: readonly OutboxOp[],
): TimerRecord[] {
  return mergePending(history, accepted)
    .map((record) => {
      if (!record.syncState) return record;
      const { syncState: _synced, ...rest } = record;
      return rest;
    })
    .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime())
    .slice(0, MAX_CACHED_SOLVES);
}

/** Applies accepted changes to this user's cached timer history. */
export function updateCachedHistory(userId: string, accepted: readonly OutboxOp[]): void {
  const changes = accepted.filter((op) => !op.kind.startsWith("trainer."));
  if (changes.length === 0) return;
  try {
    const key = timerHistoryKey(userId);
    const stored = JSON.parse(localStorage.getItem(key) ?? "[]") as TimerRecord[];
    const history = stored.map((record) => ({
      ...reviveSolve(record),
      timestamp: new Date(record.timestamp),
    })) as TimerRecord[];
    localStorage.setItem(key, JSON.stringify(applySyncedOps(history, changes)));
  } catch {
    // Storage blocked or full: the cache is a convenience, the server has it.
  }
}

function newest(solves: readonly { timestamp: Date }[]): number {
  return solves.reduce((max, s) => Math.max(max, s.timestamp.getTime()), 0);
}

/**
 * The more complete of two copies kept on this device. The timer and the
 * statistics page each keep one, and either can be the older.
 */
export function pickNewest<T extends { timestamp: Date }>(a: readonly T[], b: readonly T[]): T[] {
  const [timeA, timeB] = [newest(a), newest(b)];
  if (timeA !== timeB) return [...(timeA > timeB ? a : b)];
  return [...(a.length >= b.length ? a : b)];
}

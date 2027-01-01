import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TimerRecord } from "@/lib/stats-utils";
import { addCreate, addDelete, addUpdate } from "@/lib/offline/outbox";
import {
  MAX_CACHED_SOLVES,
  applySyncedOps,
  pickNewest,
  timerHistoryKey,
  updateCachedHistory,
} from "@/lib/offline/cached-history";

function record(id: string, at: number): TimerRecord {
  return {
    id,
    serverId: id,
    time: 10_000,
    timestamp: new Date(at),
    scramble: "R",
    penalty: "none",
    finalTime: 10_000,
    event: "333",
    sessionId: "s",
  };
}
const create = (clientSolveId: string, solvedAt: number) => ({
  clientSolveId,
  sessionId: "s",
  event: "333",
  scramble: "F",
  time: 9_000,
  penalty: "none" as const,
  solvedAt,
});

describe("applySyncedOps", () => {
  it("adds, edits and removes what synced, newest first and unmarked", () => {
    let ops = addCreate([], create("aaaaaaaa", 5_000));
    ops = addUpdate(ops, { solveId: "old" }, { penalty: "+2" });
    ops = addDelete(ops, { solveId: "gone" });
    const next = applySyncedOps([record("gone", 1), record("old", 2)], ops);
    expect(next.map((r) => r.id)).toEqual(["c:aaaaaaaa", "old"]);
    expect(next[1].finalTime).toBe(12_000);
    expect(next.every((r) => r.syncState === undefined)).toBe(true);
  });

  it("stays within what the timer keeps", () => {
    const many = Array.from({ length: MAX_CACHED_SOLVES }, (_, i) => record(`r${i}`, i));
    const next = applySyncedOps(many, addCreate([], create("aaaaaaaa", 1e6)));
    expect(next).toHaveLength(MAX_CACHED_SOLVES);
    expect(next[0].id).toBe("c:aaaaaaaa");
  });
});

describe("updateCachedHistory", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps solves synced from another page for the next offline visit", () => {
    updateCachedHistory("u1", addCreate([], create("aaaaaaaa", 5_000)));
    const saved = JSON.parse(store.get(timerHistoryKey("u1"))!);
    expect(saved).toHaveLength(1);
    expect(saved[0].id).toBe("c:aaaaaaaa");
  });
});

describe("pickNewest", () => {
  it("uses the copy with the latest solve, else the longer one", () => {
    const stale = [record("a", 1), record("b", 2)];
    const fresh = [record("c", 9)];
    expect(pickNewest(stale, fresh).map((r) => r.id)).toEqual(["c"]);
    expect(pickNewest(fresh, stale).map((r) => r.id)).toEqual(["c"]);
    expect(pickNewest([], stale)).toHaveLength(2);
    expect(pickNewest([record("b", 2)], stale)).toHaveLength(2);
  });
});

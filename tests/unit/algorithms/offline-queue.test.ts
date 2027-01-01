import { describe, expect, it } from "vitest";
import { DAY_MS, localDay } from "@/lib/algorithms/day";
import {
  applyPendingPractice,
  buildOfflineQueue,
  type OfflinePack,
  type PackEntry,
} from "@/lib/algorithms/offline-queue";
import { applyReview, startLearningState, type MemoryState } from "@/lib/algorithms/srs";
import { addTrainerOp, type OutboxOp } from "@/lib/offline/outbox";

const T0 = new Date(2026, 5, 10, 12).getTime();
const day0 = localDay(new Date(T0));
const day1 = localDay(new Date(T0 + DAY_MS));

function detail(id: string, setSlug = "pll") {
  return {
    key: `case:${id}`,
    ref: { kind: "case" as const, caseId: id },
    name: `${id} Perm`,
    setName: setSlug.toUpperCase(),
    setSlug,
    href: `/cube-lab/algorithm-trainer/cases/${id}`,
    puzzle: "3x3x3",
    notation: "R U R' U'",
    hints: [],
    notes: null,
  };
}

/** An algorithm learned on day 0 and answered "good" twice: due on day 1. */
function learned(id: string, setSlug = "pll"): PackEntry {
  let state: MemoryState = startLearningState(T0);
  for (const at of [T0, T0 + 60_000]) {
    state = applyReview(state, "good", { now: at, day: day0, seed: `case:${id}` }).state;
  }
  return { ...detail(id, setSlug), state, speed: null } as unknown as PackEntry;
}

/** Like `learned`, but in long-term review, which the daily limit applies to. */
function reviewing(id: string): PackEntry {
  const entry = learned(id);
  return { ...entry, state: { ...entry.state, stage: "reviewing" } };
}

function pack(overrides: Partial<OfflinePack> = {}): OfflinePack {
  return {
    builtFor: day0,
    limits: { newPerDay: 3, reviewsPerDay: 30 },
    today: { limitedReviews: 0, newLearned: 0 },
    tracked: [],
    focus: {
      name: "PLL",
      remaining: 4,
      upcoming: ["n1", "n2", "n3", "n4"].map((id) => detail(id)),
    },
    customSets: [],
    ...overrides,
  } as OfflinePack;
}

const queue = (p: OfflinePack, ops: OutboxOp[], request: Parameters<typeof buildOfflineQueue>[2], day = day1) =>
  buildOfflineQueue(p, applyPendingPractice(p, ops, day), request, day);

describe("offline practice queues", () => {
  it("finds what became due since the pack was stored", () => {
    const p = pack({ tracked: [learned("t"), learned("y")] });
    expect(queue(p, [], { mode: "due" }, day0).items).toHaveLength(0);
    expect(queue(p, [], { mode: "due" }, day1).items.map((i) => i.name)).toEqual([
      "t Perm",
      "y Perm",
    ]);
  });

  it("counts practice done offline, so finished reviews don't come back", () => {
    const p = pack({ tracked: [learned("t")] });
    const at = T0 + DAY_MS;
    const ops = addTrainerOp(
      [],
      {
        kind: "trainer.review",
        ref: { kind: "case", caseId: "t" },
        rating: "good",
        mode: "due",
        clientReviewId: "offline-review-1",
        expectedReviewCount: 2,
        day: day1,
        at,
      },
      at,
    );
    expect(queue(p, ops, { mode: "due" }).items).toHaveLength(0);
  });

  it("offers the next new algorithms within today's allowance", () => {
    const p = pack();
    expect(queue(p, [], { mode: "learn" }).items.map((i) => i.name)).toEqual([
      "n1 Perm",
      "n2 Perm",
      "n3 Perm",
    ]);

    // Two introduced offline today: they're learning now, and one new is left.
    let ops: OutboxOp[] = [];
    for (const id of ["n1", "n2"]) {
      ops = addTrainerOp(ops, {
        kind: "trainer.start",
        ref: { kind: "case", caseId: id },
        day: day1,
        at: T0 + DAY_MS,
      });
    }
    const learn = queue(p, ops, { mode: "learn" });
    expect(learn.items.map((i) => i.name)).toEqual(["n3 Perm"]);
    expect(learn.items[0].state).toBeNull();
    // ...and the two just introduced are due for their next learning step.
    expect(queue(p, ops, { mode: "due" }).items.map((i) => i.name)).toEqual([
      "n1 Perm",
      "n2 Perm",
    ]);
  });

  it("respects the daily review limit, using today's counts from the pack", () => {
    const p = pack({
      builtFor: day1,
      limits: { newPerDay: 3, reviewsPerDay: 1 },
      today: { limitedReviews: 0, newLearned: 3 },
      tracked: [reviewing("a"), reviewing("b")],
    });
    const due = queue(p, [], { mode: "due" });
    expect(due.items).toHaveLength(1);
    expect(due.heldBack).toBe(1);
    expect(queue(p, [], { mode: "due", ignoreLimit: true }).items).toHaveLength(2);
    expect(queue(p, [], { mode: "learn" }).learnBlockedBy).toBe("backlog");
  });

  it("revises one set, and says which chosen algorithms aren't on this device", () => {
    const p = pack({ tracked: [learned("t", "pll"), learned("x", "oll")] });
    const revision = queue(p, [], { mode: "revision", setSlug: "oll" });
    expect(revision.items.map((i) => i.name)).toEqual(["x Perm"]);
    expect(revision.scope).toBe("OLL");

    const custom = queue(p, [], { mode: "custom", caseIds: ["t", "missing"] });
    expect(custom.items.map((i) => i.name)).toEqual(["t Perm"]);
    expect(custom.unavailable).toBe(1);
  });

  it("ignores practice the server refused", () => {
    const p = pack();
    const ops = addTrainerOp([], {
      kind: "trainer.start",
      ref: { kind: "case", caseId: "n1" },
      day: day1,
      at: T0 + DAY_MS,
    }).map((op) => ({ ...op, failed: { reason: "no", at: 1 } }));
    expect(applyPendingPractice(p, ops, day1).tracked).toHaveLength(0);
  });
});

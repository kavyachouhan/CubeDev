import { describe, expect, it } from "vitest";
import { caseGroup, caseHref, isStarterCase } from "@/lib/algorithms/catalog";
import {
  computeStreak,
  DAY_MS,
  isCurrentDay,
  isValidDay,
  localDay,
  shiftDayKey,
} from "@/lib/algorithms/day";
import {
  assessWeakness,
  compareNew,
  newAllowance,
  selectDue,
  selectWeak,
} from "@/lib/algorithms/queue";
import { recommendSession, type RecommendationInput } from "@/lib/algorithms/recommend";
import { advanceSession, buildSession } from "@/lib/algorithms/session";
import { setupFor } from "@/lib/algorithms/setup";
import { startLearningState, type MemoryState } from "@/lib/algorithms/srs";

const day = localDay(new Date(2026, 4, 10, 12));
const entry = (key: string, patch: Partial<MemoryState> = {}) => ({
  key,
  state: {
    ...startLearningState(day.start - 10 * DAY_MS),
    stage: "reviewing" as const,
    stability: 10,
    dueAt: day.start,
    ...patch,
  },
});

describe("selectDue", () => {
  const entries = [
    entry("steady", { stability: 40 }),
    entry("fragile", { stability: 2 }),
    entry("mastered", { stage: "mastered", stability: 20 }),
    entry("later", { dueAt: day.end }),
    entry("learning", { stage: "learning" }),
  ];

  it("puts learning first, then the most likely to be forgotten, and includes mastered", () => {
    expect(selectDue(entries, day, 10).map((e) => e.key)).toEqual([
      "learning",
      "fragile",
      "mastered",
      "steady",
    ]);
  });

  it("applies the limit to long-term reviews only", () => {
    expect(selectDue(entries, day, 1).map((e) => e.key)).toEqual(["learning", "fragile"]);
    expect(selectDue(entries, day, -3).map((e) => e.key)).toEqual(["learning"]);
  });
});

describe("weakness", () => {
  it("needs evidence of forgetting", () => {
    expect(assessWeakness(entry("a").state)).toBeNull();
    expect(assessWeakness(entry("a", { recentRatings: ["hard", "good"] }).state)).toBeNull();
  });

  it("explains itself and ranks the worst first", () => {
    const list = selectWeak([
      entry("mild", { recentRatings: ["good", "good", "good", "again", "good"], lapseCount: 1 }),
      entry("bad", { recentRatings: ["again", "again", "good"], lapseCount: 4 }),
      entry("fine", { recentRatings: ["good"] }),
    ]);
    expect(list.map((e) => e.key)).toEqual(["bad", "mild"]);
    expect(list[0].weakness.reason).toBe("Missed 2 of the last 3 tries");
  });

  it("clears after three clean recalls and flags stuck algorithms", () => {
    expect(
      assessWeakness(
        entry("a", { recentRatings: ["again", "good", "easy", "good"], lapseCount: 5 }).state,
      ),
    ).toBeNull();
    expect(assessWeakness(entry("a", { lapseCount: 6 }).state)?.stuck).toBe(true);
  });
});

describe("new algorithms", () => {
  it("orders starter, then frequency, then difficulty", () => {
    const list = [
      { id: "rare", isStarter: false, frequency: 1, difficulty: 1, order: 1 },
      { id: "hard", isStarter: false, frequency: 4, difficulty: 8, order: 2 },
      { id: "easy", isStarter: false, frequency: 4, difficulty: 3, order: 3 },
      { id: "starter", isStarter: true, frequency: 1, difficulty: 9, order: 4 },
    ];
    expect(list.sort(compareNew).map((c) => c.id)).toEqual(["starter", "easy", "hard", "rare"]);
  });

  it("respects the allowance and pauses for a backlog", () => {
    const limits = { newPerDay: 3, reviewsPerDay: 30 };
    expect(newAllowance(limits, 1, 30)).toBe(2);
    expect(newAllowance(limits, 5, 0)).toBe(0);
    expect(newAllowance(limits, 0, 31)).toBe(0);
  });
});

describe("recommendSession", () => {
  const base: RecommendationInput = {
    dueNow: 0,
    dueTotal: 0,
    newNow: 0,
    focusRemaining: 10,
    focusName: "PLL",
    weak: 0,
    learned: 5,
  };
  it.each([
    ["due", { dueNow: 4, dueTotal: 4, newNow: 3, weak: 9 }],
    ["learn", { newNow: 3, weak: 9 }],
    ["weak", { weak: 3 }],
    ["done", { weak: 2 }],
    ["choose-focus", { focusRemaining: 0 }],
  ] as const)("recommends %s", (kind, patch) => {
    expect(recommendSession({ ...base, ...patch }).kind).toBe(kind);
  });

  it("says how many reviews are held back", () => {
    expect(recommendSession({ ...base, dueNow: 30, dueTotal: 42 }).reason).toContain("12 more");
  });
});

describe("session order", () => {
  it("tests a new algorithm soon after introducing it", () => {
    let queue = buildSession([
      { key: "a", isNew: true },
      { key: "b", isNew: true },
      { key: "c", isNew: false },
    ]);
    queue = advanceSession(queue, true);
    expect(queue.map((c) => `${c.key}:${c.phase}`)).toEqual(["b:intro", "a:recall", "c:recall"]);
  });

  it("repeats after a gap, never loses a lone card, and ends", () => {
    const queue = buildSession(["a", "b", "c", "d", "e"].map((key) => ({ key, isNew: false })));
    expect(advanceSession(queue, true).map((c) => c.key)).toEqual(["b", "c", "d", "a", "e"]);
    const lone = buildSession([{ key: "a", isNew: false }]);
    expect(advanceSession(lone, true)).toHaveLength(1);
    expect(advanceSession(lone, false)).toEqual([]);
    expect(advanceSession([], true)).toEqual([]);
  });
});

describe("catalog", () => {
  it.each([
    ["pll", "T Perm", "Adjacent corner swap", true],
    ["pll", "Na Perm", "Diagonal corner swap", false],
    ["oll", "OLL 27", "Cross", true],
    ["oll", "OLL 45", "T shapes", true],
    ["oll", "OLL 44", "P shapes", true],
    ["oll", "OLL 2", "Dots", false],
    ["f2l", "F2L 4", "Basic inserts", true],
    ["f2l", "F2L 14", "All other cases", false],
    ["coll", "AS1", "Antisune", false],
    ["cll-2x2", "Pi6", "Pi", false],
    ["eg-1-2x2", "EG1-S3", "Sune", false],
    ["zbll", "T-EPLL-Ua", "T", false],
    ["zbll", "AntiSune-1", "Antisune", false],
    ["mystery", "Whatever", "Other", false],
  ])("%s %s is in %s", (slug, caseName, group, starter) => {
    expect(caseGroup(slug, { caseName })).toBe(group);
    expect(isStarterCase(slug, { caseName })).toBe(starter);
  });

  it("covers all 57 OLL cases", () => {
    for (let n = 1; n <= 57; n++) {
      expect(caseGroup("oll", { caseName: `OLL ${n}` })).not.toBe("Other");
    }
  });

  it("lets admins override both", () => {
    const item = { caseName: "T Perm", group: "Mine", isStarter: false };
    expect(caseGroup("pll", item)).toBe("Mine");
    expect(isStarterCase("pll", item)).toBe(false);
  });

  it("links carry the set", () => {
    expect(caseHref("as1", "coll")).toBe("/cube-lab/algorithm-trainer/cases/as1?set=coll");
  });
});

describe("days", () => {
  it("validates client days", () => {
    expect(isValidDay(day)).toBe(true);
    expect(isValidDay({ ...day, key: "2026-5-10" })).toBe(false);
    expect(isValidDay({ ...day, end: day.end + DAY_MS })).toBe(false);
    expect(isValidDay({ ...day, key: shiftDayKey(day.key, 3) })).toBe(false);
    expect(isCurrentDay(day, day.start + 1)).toBe(true);
    expect(isCurrentDay(day, day.end + DAY_MS)).toBe(false);
  });

  it("computes streaks across month ends and before today's practice", () => {
    const keys = ["2026-04-29", "2026-04-30", "2026-05-01", "2026-05-08", "2026-05-09"];
    expect(computeStreak(keys, "2026-05-10")).toEqual({ current: 2, longest: 3, activeToday: false });
    expect(computeStreak([...keys, "2026-05-10"], "2026-05-10").current).toBe(3);
    expect(computeStreak([], "2026-05-10")).toEqual({ current: 0, longest: 0, activeToday: false });
  });
});

describe("setupFor", () => {
  it("inverts the solution instead of repeating it", () => {
    expect(setupFor("R U R' U'")).toBe("U R U' R'");
    expect(setupFor("F R2 u’")).toBe("u R2' F'");
  });
  it("returns null for notation it can't read", () => {
    expect(setupFor("do the thing!")).toBeNull();
    expect(setupFor("  ")).toBeNull();
  });
});

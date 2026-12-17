import { describe, expect, it } from "vitest";
import { Alg } from "cubing/alg";
import { cube3x3x3 } from "cubing/puzzles";
import { anglePlayerAlg, randomAngle } from "@/lib/algorithms/angle";
import { assessWeakness, selectWeak } from "@/lib/algorithms/queue";
import {
  addRecallTime,
  measureRecallSpeeds,
  MIN_RECALL_SAMPLES,
  RECALL_SAMPLES,
} from "@/lib/algorithms/recall-speed";
import { startLearningState, type MemoryState } from "@/lib/algorithms/srs";

/** A random source that returns the given values in turn. */
const sequence = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

describe("case angle", () => {
  it("turns last-layer and 2x2 cases, but not F2L or the user's own", () => {
    expect(randomAngle("pll", "3x3x3")).not.toBeNull();
    expect(randomAngle("zbll", "3x3x3")).not.toBeNull();
    expect(randomAngle("cll-2x2", "2x2x2")).not.toBeNull();
    expect(randomAngle("f2l", "3x3x3")).toBeNull();
    expect(randomAngle(null, "3x3x3")).toBeNull();
  });

  it("reaches every angle", () => {
    const seen = new Set(
      [0, 0.25, 0.5, 0.75, 0.999].map((r) => randomAngle("oll", "3x3x3", () => r)?.auf),
    );
    expect(seen).toEqual(new Set(["", "U", "U2", "U'"]));
  });

  it("leaves the plain algorithm alone when there is no angle", () => {
    expect(anglePlayerAlg("R U R' U'", null)).toBe("R U R' U'");
    expect(anglePlayerAlg("R U R' U'", { auf: "", offset: "" })).toBe("R U R' U'");
  });

  it.each([
    [0, 0],
    [0.3, 0.6],
    [0.6, 0.9],
    [0.9, 0.3],
  ])("draws a case that the AUF and the algorithm solve (%s, %s)", async (a, b) => {
    const tPerm = "R U R' U' R' F R2 U' R' U' R U R' F'";
    const angle = randomAngle("pll", "3x3x3", sequence(a, b))!;
    const kpuzzle = await cube3x3x3.kpuzzle();
    // The player draws the inverse of the moves it is given.
    const drawn = kpuzzle.defaultPattern().applyAlg(new Alg(anglePlayerAlg(tPerm, angle)).invert());
    const solved = drawn.applyAlg(angle.auf).applyAlg(tPerm);
    expect(solved.isIdentical(kpuzzle.defaultPattern().applyAlg(angle.offset))).toBe(true);
  });
});

describe("recall speed", () => {
  const times = (ms: number, n = MIN_RECALL_SAMPLES) => Array.from({ length: n }, () => ms);

  it("keeps only the most recent times", () => {
    let kept: number[] | undefined;
    for (let i = 0; i < RECALL_SAMPLES + 3; i++) kept = addRecallTime(kept, i);
    expect(kept).toHaveLength(RECALL_SAMPLES);
    expect(kept?.[0]).toBe(3);
  });

  it("needs enough recalls, and enough of the set, before judging", () => {
    const [few, alone] = measureRecallSpeeds([
      { group: "pll", times: times(5000, MIN_RECALL_SAMPLES - 1) },
      { group: "pll", times: times(5000) },
    ]);
    expect(few).toBeNull();
    expect(alone).toMatchObject({ medianMs: 5000, baselineMs: null, slow: false });
  });

  it("flags an algorithm well behind the rest of its set, and only within its set", () => {
    const speeds = measureRecallSpeeds([
      { group: "pll", times: times(1000) },
      { group: "pll", times: times(1100) },
      { group: "pll", times: times(1200) },
      { group: "pll", times: times(3500) },
      // ZBLL is slower overall; it doesn't make PLL look fast or itself slow.
      { group: "zbll", times: times(3500) },
      { group: "zbll", times: times(3600) },
      { group: "zbll", times: times(3700) },
      { group: "zbll", times: times(3900) },
    ]);
    expect(speeds.map((s) => s?.slow)).toEqual([false, false, false, true, false, false, false, false]);
  });

  it("ignores small differences in a quick set", () => {
    const speeds = measureRecallSpeeds(
      [400, 420, 450, 900].map((ms) => ({ group: "pll", times: times(ms) })),
    );
    // Twice the typical time, but well under a second slower.
    expect(speeds[3]?.slow).toBe(false);
  });
});

describe("slow recognition as a weakness", () => {
  const reviewing: MemoryState = {
    ...startLearningState(0),
    stage: "reviewing",
    recentRatings: ["good", "good", "good"],
  };
  const slow = { medianMs: 3500, samples: 5, baselineMs: 1200, slow: true };

  it("lists a remembered but slow algorithm, with the times", () => {
    const weakness = assessWeakness(reviewing, slow);
    expect(weakness).toMatchObject({ kind: "speed", stuck: false });
    expect(weakness?.reason).toContain("3.50s");
    expect(assessWeakness(reviewing, { ...slow, slow: false })).toBeNull();
  });

  it("puts forgetting first", () => {
    const missed: MemoryState = { ...reviewing, recentRatings: ["good", "again"], lapseCount: 3 };
    expect(assessWeakness(missed, slow)?.kind).toBe("memory");
    const list = selectWeak([
      { key: "slow", state: reviewing, speed: slow },
      { key: "missed", state: missed },
    ]);
    expect(list.map((e) => e.key)).toEqual(["missed", "slow"]);
  });
});

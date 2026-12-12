import { describe, expect, it } from "vitest";
import { DAY_MS, dueInDays, localDay, type TrainerDay } from "@/lib/algorithms/day";
import {
  applyReview,
  fromLegacy,
  isDue,
  knownCheckDays,
  markKnownState,
  MAX_INTERVAL_DAYS,
  predictedRecall,
  previewIntervals,
  RATINGS,
  retrievability,
  startLearningState,
  type MemoryState,
  type Rating,
} from "@/lib/algorithms/srs";

const START = new Date(2026, 2, 2, 12).getTime();
const dayAt = (n: number): TrainerDay => localDay(new Date(2026, 2, 2 + n, 12));
const ctx = (n: number) => ({ now: dayAt(n).start + DAY_MS / 2, day: dayAt(n), seed: "case-1" });

function review(state: MemoryState, rating: Rating, dayOffset: number) {
  return applyReview(state, rating, ctx(dayOffset));
}

/** Learns on day 0 and graduates on day 1. */
function graduated(): MemoryState {
  let state = startLearningState(START, 5);
  state = review(state, "good", 0).state;
  state = review(state, "good", 0).state;
  return review(state, "good", 1).state;
}

const dayOf = (state: MemoryState) =>
  Math.round((localDay(new Date(state.dueAt)).start - dayAt(0).start) / DAY_MS);

describe("learning steps", () => {
  it("needs two recalls today and one on a later day", () => {
    let state = startLearningState(START, 5);
    expect(isDue(state, dayAt(0))).toBe(true);

    state = review(state, "good", 0).state;
    expect(state).toMatchObject({ stage: "learning", learningStep: 1 });
    expect(isDue(state, dayAt(0))).toBe(true);

    state = review(state, "good", 0).state;
    expect(state).toMatchObject({ stage: "learning", learningStep: 2, interval: 1 });
    expect(isDue(state, dayAt(0))).toBe(false);
    expect(isDue(state, dayAt(1))).toBe(true);

    const last = review(state, "good", 1);
    expect(last.state.stage).toBe("reviewing");
    expect(last.spaced).toBe(true);
  });

  it("never graduates on the day it was learned, however often it's graded easy", () => {
    let state = startLearningState(START, 1);
    for (let i = 0; i < 6; i++) state = review(state, "easy", 0).state;
    expect(state.stage).toBe("learning");
    expect(dayOf(state)).toBe(1);
  });

  it("repeats the step on hard and restarts on again", () => {
    let state = review(startLearningState(START), "good", 0).state;
    expect(review(state, "hard", 0).state.learningStep).toBe(1);
    expect(review(state, "again", 0).state.learningStep).toBe(0);

    state = review(state, "good", 0).state;
    const failed = review(state, "again", 1).state;
    expect(failed).toMatchObject({ stage: "learning", learningStep: 0, lapseCount: 0 });
    expect(isDue(failed, dayAt(1))).toBe(true);
  });
});

describe("long-term review", () => {
  it("lengthens intervals on time and reaches mastery, which stays scheduled", () => {
    let state = graduated();
    let offset = 1;
    const intervals = [state.interval];
    for (let i = 0; i < 6; i++) {
      offset = dayOf(state);
      state = review(state, "good", offset).state;
      intervals.push(state.interval);
    }
    for (let i = 1; i < intervals.length; i++) {
      expect(intervals[i]).toBeGreaterThanOrEqual(Math.min(intervals[i - 1], MAX_INTERVAL_DAYS));
    }
    expect(state.stage).toBe("mastered");
    expect(state.masteredAt).toBeDefined();
    expect(state.interval).toBeLessThanOrEqual(MAX_INTERVAL_DAYS);
    expect(isDue(state, dayAt(offset + state.interval))).toBe(true);
  });

  it("does not master on stability alone", () => {
    const state = { ...graduated(), stability: 60, consecutiveCorrect: 1 };
    expect(review(state, "easy", dayOf(state)).state.stage).toBe("reviewing");
  });

  it("sends a forgotten algorithm back to learning with less stability", () => {
    const state: MemoryState = {
      ...graduated(),
      stage: "mastered",
      stability: 40,
      masteredAt: START,
      consecutiveCorrect: 6,
    };
    const lapse = review(state, "again", dayOf(state));
    expect(lapse.correct).toBe(false);
    expect(lapse.state).toMatchObject({
      stage: "learning",
      lapseCount: 1,
      consecutiveCorrect: 0,
      masteredAt: undefined,
    });
    expect(lapse.state.stability).toBeLessThan(state.stability);
    expect(lapse.state.difficulty).toBeGreaterThan(state.difficulty);
  });

  it("brings repeatedly forgotten algorithms back sooner", () => {
    const steady = graduated();
    const shaky: MemoryState = { ...steady, difficulty: 9.5 };
    const at = dayOf(steady);
    expect(review(shaky, "good", at).state.interval).toBeLessThan(
      review(steady, "good", at).state.interval,
    );
  });

  it("counts hard as remembered, with a shorter interval than good", () => {
    const state = graduated();
    const previews = previewIntervals(state, ctx(dayOf(state)));
    expect(review(state, "hard", dayOf(state)).correct).toBe(true);
    expect(previews.again.days).toBeLessThan(previews.hard.days);
    expect(previews.hard.days).toBeLessThanOrEqual(previews.good.days);
    expect(previews.good.days).toBeLessThanOrEqual(previews.easy.days);
  });

  it("credits remembering an overdue algorithm", () => {
    const state = graduated();
    const onTime = review(state, "good", dayOf(state)).state;
    const late = review(state, "good", dayOf(state) + 20).state;
    expect(late.stability).toBeGreaterThan(onTime.stability);
  });
});

describe("extra practice", () => {
  it("leaves the schedule alone on success", () => {
    const state = graduated();
    for (const rating of ["hard", "good", "easy"] as const) {
      const result = review(state, rating, 1);
      expect(result).toMatchObject({ scheduled: false, spaced: false });
      expect(result.state).toMatchObject({
        stage: state.stage,
        stability: state.stability,
        interval: state.interval,
        dueAt: state.dueAt,
        lastReviewedAt: state.lastReviewedAt,
        reviewCount: state.reviewCount + 1,
      });
    }
  });

  it("still treats forgetting as forgetting", () => {
    const result = review(graduated(), "again", 1);
    expect(result.scheduled).toBe(true);
    expect(result.spaced).toBe(false);
    expect(result.state.stage).toBe("learning");
  });
});

describe("determinism and memory model", () => {
  it("gives the same answer for the same input, and differs by item", () => {
    const state: MemoryState = { ...graduated(), stability: 40 };
    const at = ctx(dayOf(state));
    for (const rating of RATINGS) {
      expect(applyReview(state, rating, at)).toEqual(applyReview(state, rating, at));
    }
    const spread = new Set(
      Array.from({ length: 20 }, (_, i) =>
        applyReview({ ...state, stability: 25 }, "hard", { ...at, seed: `case-${i}` }).state.interval,
      ),
    );
    expect(spread.size).toBeGreaterThan(1);
  });

  it("predicts 90% recall after one stability", () => {
    expect(retrievability(10, 0)).toBe(1);
    expect(retrievability(10, 10)).toBeCloseTo(0.9, 5);
    const state = graduated();
    expect(predictedRecall(state, state.dueAt + 30 * DAY_MS)).toBeLessThan(
      predictedRecall(state, state.dueAt),
    );
  });

  it("does not mutate its input", () => {
    const state = Object.freeze({ ...graduated(), recentRatings: Object.freeze([]) as never });
    expect(() => review(state, "again", 5)).not.toThrow();
  });
});

describe("already known", () => {
  it("schedules a check-up instead of skipping review", () => {
    const state = markKnownState(null, { now: START, day: dayAt(0), checkInDays: 7 });
    expect(state.stage).toBe("reviewing");
    expect(dayOf(state)).toBe(7);
    expect(review(state, "again", 7).state.stage).toBe("learning");
  });

  it("spreads a bulk mark over several days", () => {
    const days = Array.from({ length: 505 }, (_, i) => knownCheckDays(i, 505));
    const perDay = new Map<number, number>();
    for (const d of days) perDay.set(d, (perDay.get(d) ?? 0) + 1);
    expect(Math.min(...days)).toBe(7);
    expect(Math.max(...days)).toBeLessThanOrEqual(35);
    expect(Math.max(...perDay.values())).toBeLessThanOrEqual(19);
    expect(knownCheckDays(9, 10)).toBe(7);
  });
});

describe("legacy conversion", () => {
  it("maps interval to stability and ease to difficulty", () => {
    const row = { learningStage: "reviewing" as const, interval: 12, reviewCount: 5, lapseCount: 1 };
    expect(fromLegacy({ ...row, easeFactor: 2.5 })).toMatchObject({ stability: 12, difficulty: 5 });
    expect(fromLegacy({ ...row, easeFactor: 1.3 }).difficulty).toBe(10);
    expect(fromLegacy({ ...row, easeFactor: 3.5 }).difficulty).toBe(1);
  });

  it("keeps a reviewed learning case on its final step and an unseen one on its first", () => {
    const row = { learningStage: "learning" as const, interval: 1, easeFactor: 2.5, lapseCount: 0 };
    expect(fromLegacy({ ...row, reviewCount: 1 }).learningStep).toBe(2);
    expect(fromLegacy({ ...row, reviewCount: 0 }).learningStep).toBe(0);
  });
});

describe("due dates", () => {
  it("stay on the intended calendar day for a year, including DST changes", () => {
    for (let n = 0; n < 365; n += 7) {
      const day = localDay(new Date(2026, 0, 1 + n, 12));
      for (const ahead of [1, 30, 90]) {
        const due = localDay(new Date(dueInDays(day, ahead)));
        expect(due.key).toBe(localDay(new Date(2026, 0, 1 + n + ahead, 12)).key);
      }
    }
  });
});

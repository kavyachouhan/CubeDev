/** Turns the user's real numbers into one next step. */

export interface RecommendationInput {
  /** Reviews available now, after the daily limit. */
  dueNow: number;
  /** Everything due, ignoring the daily limit. */
  dueTotal: number;
  /** New algorithms available now, after the daily allowance. */
  newNow: number;
  /** Unlearned algorithms left in the focus. */
  focusRemaining: number;
  focusName: string | null;
  weak: number;
  learned: number;
}

export type RecommendationKind = "due" | "learn" | "weak" | "choose-focus" | "done";

export interface Recommendation {
  kind: RecommendationKind;
  title: string;
  reason: string;
  /** Estimated session length; 0 when there is nothing to do. */
  minutes: number;
}

const SECONDS_PER_REVIEW = 20;
const SECONDS_PER_NEW = 100;
/** Fewer weak algorithms than this don't make a worthwhile session. */
const MIN_WEAK = 3;

const minutes = (seconds: number) => Math.max(1, Math.round(seconds / 60));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function recommendSession(input: RecommendationInput): Recommendation {
  if (input.dueNow > 0) {
    const heldBack = input.dueTotal - input.dueNow;
    return {
      kind: "due",
      title: `Review ${plural(input.dueNow, "algorithm")}`,
      reason:
        heldBack > 0
          ? `The ones you're most likely to forget come first. ${heldBack} more can wait, to stay within your daily limit.`
          : "These are due today, before you start to forget them.",
      minutes: minutes(input.dueNow * SECONDS_PER_REVIEW),
    };
  }
  if (input.newNow > 0) {
    return {
      kind: "learn",
      title: `Learn ${plural(input.newNow, "new algorithm")}`,
      reason:
        input.learned === 0
          ? `Start with the most useful cases in ${input.focusName}. Reviews are scheduled for you.`
          : `Your reviews are done, so there's room for more from ${input.focusName}.`,
      minutes: minutes(input.newNow * SECONDS_PER_NEW),
    };
  }
  if (input.weak >= MIN_WEAK) {
    return {
      kind: "weak",
      title: `Fix ${plural(input.weak, "weak algorithm")}`,
      reason:
        "You keep missing these, or take a while to recognise them. A short session now saves repeated reviews later.",
      minutes: minutes(input.weak * SECONDS_PER_REVIEW),
    };
  }
  if (input.focusRemaining === 0) {
    return {
      kind: "choose-focus",
      title: "Choose what to learn next",
      reason: input.focusName
        ? `You've started every algorithm in ${input.focusName}. Pick another set to keep going.`
        : "Pick a set from the library to begin.",
      minutes: 0,
    };
  }
  return {
    kind: "done",
    title: "You're done for today",
    reason:
      input.dueTotal > 0
        ? "You've reached your daily review limit. The rest will be waiting tomorrow."
        : "Nothing needs attention. Spacing your practice is what makes it stick.",
    minutes: 0,
  };
}

/**
 * How quickly the user recognises each algorithm's case. Remembering an
 * algorithm isn't enough if spotting its case takes seconds: in a solve that
 * pause costs as much as a slow execution.
 *
 * Each algorithm is compared with the user's own typical time in the same set,
 * so a harder set doesn't make everything in it look slow.
 */

/** Recall times kept per algorithm. */
export const RECALL_SAMPLES = 10;
/** Timed recalls needed before an algorithm's speed is judged. */
export const MIN_RECALL_SAMPLES = 5;
/** Algorithms with enough timed recalls needed for a set's typical time to mean anything. */
export const MIN_BASELINE_ALGORITHMS = 4;
/** Slow means at least this many times the set's typical time... */
const SLOW_RATIO = 1.5;
/** ...and at least this much slower, so quick sets don't flag tiny differences. */
const SLOW_MARGIN_MS = 1000;

export interface RecallSpeed {
  /** Median of the recent timed recalls. */
  medianMs: number;
  samples: number;
  /** The user's typical time across the set; null until enough of the set is timed. */
  baselineMs: number | null;
  slow: boolean;
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Appends a recall time, keeping the most recent ones. */
export function addRecallTime(times: number[] | undefined, ms: number): number[] {
  return [...(times ?? []), ms].slice(-RECALL_SAMPLES);
}

/**
 * Recall speed of each entry, judged against the others in its group (its
 * set). Null for entries with too few timed recalls.
 */
export function measureRecallSpeeds(
  entries: Array<{ group: string; times: number[] }>,
): Array<RecallSpeed | null> {
  const medians = entries.map((e) =>
    e.times.length >= MIN_RECALL_SAMPLES ? median(e.times) : null,
  );

  const byGroup = new Map<string, number[]>();
  entries.forEach((entry, i) => {
    const m = medians[i];
    if (m === null) return;
    byGroup.set(entry.group, [...(byGroup.get(entry.group) ?? []), m]);
  });
  const baselines = new Map<string, number>();
  for (const [group, values] of byGroup) {
    if (values.length >= MIN_BASELINE_ALGORITHMS) baselines.set(group, median(values));
  }

  return entries.map((entry, i) => {
    const medianMs = medians[i];
    if (medianMs === null) return null;
    const baselineMs = baselines.get(entry.group) ?? null;
    return {
      medianMs,
      samples: entry.times.length,
      baselineMs,
      slow:
        baselineMs !== null &&
        medianMs >= baselineMs * SLOW_RATIO &&
        medianMs - baselineMs >= SLOW_MARGIN_MS,
    };
  });
}

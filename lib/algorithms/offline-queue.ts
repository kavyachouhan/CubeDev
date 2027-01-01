/**
 * Practice queues without a connection.
 *
 * The server sends an offline pack (convex/trainerViews.ts getOfflinePack):
 * the user's algorithms with their memory state, the next ones to learn and
 * the daily limits. Offline, the practice already done on this device but not
 * yet synced is replayed on top (`applyPendingPractice`), and queues are built
 * with the same rules as getPracticeQueue (`buildOfflineQueue`). The replay
 * uses the same scheduler, seeded the same way, so it matches what the server
 * will compute when the practice syncs.
 *
 * Pure: no storage, network or React.
 */
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";
import type { OutboxOp } from "../offline/outbox";
import { isTrainerOp, trainerRefKey } from "../offline/outbox";
import type { TrainerDay } from "./day";
import type { PracticeRequest } from "./practice-url";
import { newAllowance, selectDue, selectWeak } from "./queue";
import { applyReview, isDue, predictedRecall, startLearningState } from "./srs";

export type OfflinePack = NonNullable<
  FunctionReturnType<typeof api.trainerViews.getOfflinePack>
>;
export type PackEntry = OfflinePack["tracked"][number];
type PackDetail = NonNullable<OfflinePack["focus"]>["upcoming"][number];

export type PracticeQueue = NonNullable<
  FunctionReturnType<typeof api.trainerViews.getPracticeQueue>
>;

export interface PracticeCounts {
  /** Long-term reviews done today: what the daily review limit counts. */
  limitedReviews: number;
  newLearned: number;
}

export interface PackView {
  tracked: PackEntry[];
  upcoming: PackDetail[];
  counts: PracticeCounts;
}

/**
 * The pack as it will be once this device's unsynced practice reaches the
 * server: introductions start learning, answers move the schedule.
 * Undo requests for answers already sent are not replayed; an answer undone
 * before it was sent is simply gone from the outbox.
 */
export function applyPendingPractice(
  pack: OfflinePack,
  ops: readonly OutboxOp[],
  today: TrainerDay,
): PackView {
  const byKey = new Map(pack.tracked.map((entry) => [entry.key, entry]));
  const upcoming = new Map((pack.focus?.upcoming ?? []).map((d) => [d.key, d]));
  const counts: PracticeCounts =
    pack.builtFor.key === today.key ? { ...pack.today } : { limitedReviews: 0, newLearned: 0 };

  const practice = [...ops]
    .filter(isTrainerOp)
    .filter((op) => !op.failed)
    .sort((a, b) => a.seq - b.seq);

  for (const op of practice) {
    if (op.kind === "trainer.start") {
      const key = trainerRefKey(op.ref);
      const existing = byKey.get(key);
      if (existing && existing.state.stage !== "new") continue;
      const detail = existing ?? upcoming.get(key);
      if (!detail) continue;
      byKey.set(key, {
        ...detail,
        state: startLearningState(op.at),
        speed: existing?.speed ?? null,
      });
      if (op.day.key === today.key) counts.newLearned++;
    } else if (op.kind === "trainer.review") {
      const key = trainerRefKey(op.ref);
      const entry = byKey.get(key);
      if (!entry) continue;
      // Already in the pack: the server had it, but its answer never arrived.
      if (op.expectedReviewCount !== entry.state.reviewCount) continue;
      const result = applyReview(entry.state, op.rating, {
        now: op.at,
        day: op.day,
        seed: key,
      });
      byKey.set(key, { ...entry, state: result.state });
      if (op.day.key === today.key && result.spaced && entry.state.stage !== "learning") {
        counts.limitedReviews++;
      }
    }
  }

  const tracked = [...byKey.values()];
  const started = new Set(tracked.map((t) => t.key));
  return {
    tracked,
    upcoming: (pack.focus?.upcoming ?? []).filter((d) => !started.has(d.key)),
    counts,
  };
}

function toItem(entry: PackDetail, state: PackEntry["state"] | null) {
  const { key, ref, name, setName, setSlug, href, puzzle, notation, hints, notes } = entry;
  return { key, ref, name, setName, setSlug, href, puzzle, notation, hints, notes, state };
}

export interface OfflineQueue extends PracticeQueue {
  /** Asked-for algorithms that aren't stored on this device. */
  unavailable: number;
}

/** A practice session from the pack: the same choices getPracticeQueue makes. */
export function buildOfflineQueue(
  pack: OfflinePack,
  view: PackView,
  request: PracticeRequest,
  day: TrainerDay,
): OfflineQueue {
  const { tracked, upcoming, counts } = view;
  const { limits } = pack;
  const byKey = new Map(tracked.map((t) => [t.key, t]));
  const upcomingByKey = new Map(upcoming.map((d) => [d.key, d]));

  const reviewsLeft = Math.max(0, limits.reviewsPerDay - counts.limitedReviews);
  const due = selectDue(tracked, day, reviewsLeft);
  const allDue = tracked.filter((t) => isDue(t.state, day));
  const backlog = allDue.filter((t) => t.state.stage !== "learning").length;
  const allowance = newAllowance(limits, counts.newLearned, backlog);
  const newNow = Math.min(allowance, upcoming.length);
  const mostAtRiskFirst = (entries: PackEntry[]) =>
    [...entries].sort(
      (a, b) => predictedRecall(a.state, day.start) - predictedRecall(b.state, day.start),
    );

  let items: ReturnType<typeof toItem>[] = [];
  let scope: string | null = null;
  let unavailable = 0;
  const fromKeys = (keys: string[]) =>
    keys.flatMap((key) => {
      const entry = byKey.get(key);
      if (entry) return [toItem(entry, entry.state)];
      const detail = upcomingByKey.get(key);
      if (detail) return [toItem(detail, null)];
      unavailable++;
      return [];
    });
  const customSet = request.customSetId
    ? pack.customSets.find((set) => set.id === request.customSetId)
    : undefined;

  switch (request.mode) {
    case "due":
      items = (request.ignoreLimit ? selectDue(tracked, day, Infinity) : due).map((t) =>
        toItem(t, t.state),
      );
      break;
    case "learn":
      items = upcoming.slice(0, newNow).map((d) => toItem(d, null));
      scope = pack.focus?.name ?? null;
      break;
    case "weak":
      items = selectWeak(tracked).map((t) => toItem(t, t.state));
      break;
    case "revision":
      if (customSet) {
        items = mostAtRiskFirst(customSet.keys.flatMap((k) => byKey.get(k) ?? [])).map((t) =>
          toItem(t, t.state),
        );
        scope = customSet.name;
      } else if (request.setSlug) {
        const inSet = tracked.filter((t) => t.setSlug === request.setSlug);
        items = mostAtRiskFirst(inSet).map((t) => toItem(t, t.state));
        scope = inSet[0]?.setName ?? null;
      }
      break;
    case "custom":
      if (customSet) {
        items = fromKeys(customSet.keys);
        scope = customSet.name;
      } else if (request.customSetId) {
        unavailable = 1;
      } else {
        items = fromKeys([...new Set(request.caseIds ?? [])].map((id) => `case:${id}`));
      }
      break;
  }

  const focusLeft = (pack.focus?.remaining ?? 0) - (pack.focus?.upcoming.length ?? 0) + upcoming.length;
  return {
    scope,
    items,
    heldBack: allDue.length - due.length,
    learnBlockedBy:
      newNow > 0
        ? null
        : focusLeft <= 0
          ? "finished"
          : backlog > limits.reviewsPerDay
            ? "backlog"
            : "limit",
    unavailable,
  };
}

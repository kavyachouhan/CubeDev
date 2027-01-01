import { v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { getIdentityUser } from "./auth";
import { dayValidator, practiceModeValidator } from "./trainerValidators";
import {
  canUndoKnown,
  caseSlug,
  countStates,
  customSetRefs,
  describeCase,
  detailLoader,
  existingCustomSetRefs,
  getDailyStats,
  loadPublishedSets,
  loadSettings,
  loadStarterCases,
  loadTracked,
  progressRef,
  refKey,
  requireValidDay,
  resolveFocus,
  setSlug,
  type AlgorithmRef,
  type TrackedAlgorithm,
} from "./trainerModel";
import { computeStreak, DAY_MS, shiftDayKey, type TrainerDay } from "../lib/algorithms/day";
import { assessWeakness, newAllowance, selectDue, selectWeak } from "../lib/algorithms/queue";
import { recommendSession } from "../lib/algorithms/recommend";
import { isDue, predictedRecall } from "../lib/algorithms/srs";

const MAX_CUSTOM_SELECTION = 100;
/** A year of heatmap, rounded up to whole weeks. */
const HISTORY_DAYS = 371;
const FORECAST_DAYS = 14;
const RECALL_WINDOW_DAYS = 30;

/** Today's numbers, shared by the Today, practice and Progress views. */
async function loadPlan(ctx: QueryCtx, userId: Id<"users">, day: TrainerDay) {
  const [tracked, settings, today] = await Promise.all([
    loadTracked(ctx, userId),
    loadSettings(ctx, userId),
    getDailyStats(ctx, userId, day.key),
  ]);
  const focus = await resolveFocus(ctx, userId, settings.focus, tracked, day);
  const reviewsLeft = Math.max(0, settings.reviewsPerDay - (today?.limitedReviews ?? 0));
  const due = selectDue(tracked, day, reviewsLeft);
  const allDue = tracked.filter((t) => isDue(t.state, day));
  const backlog = allDue.filter((t) => t.state.stage !== "learning").length;
  const allowance = newAllowance(settings, today?.newLearned ?? 0, backlog);
  const newNow = Math.min(allowance, focus?.remaining.length ?? 0);
  const weak = selectWeak(tracked);
  return {
    tracked,
    settings,
    today,
    focus,
    due,
    dueTotal: allDue.length,
    backlog,
    newNow,
    weak,
    recommendation: recommendSession({
      dueNow: due.length,
      dueTotal: allDue.length,
      newNow,
      focusRemaining: focus?.remaining.length ?? 0,
      focusName: focus?.name ?? null,
      weak: weak.length,
      learned: tracked.length,
    }),
  };
}

async function loadHistory(ctx: QueryCtx, userId: Id<"users">, day: TrainerDay) {
  const rows = await ctx.db
    .query("algorithmDailyStats")
    .withIndex("by_user_day", (q) =>
      q
        .eq("userId", userId)
        .gte("dayKey", shiftDayKey(day.key, -HISTORY_DAYS))
        .lte("dayKey", day.key),
    )
    .collect();
  const active = rows.filter((r) => r.reviews + r.newLearned > 0);
  return { rows, streak: computeStreak(active.map((r) => r.dayKey), day.key) };
}

/** Today: what to do now, and why. */
export const getToday = query({
  args: { day: dayValidator },
  handler: async (ctx, { day }) => {
    const user = await getIdentityUser(ctx);
    if (!user) return null;
    requireValidDay(day);

    const plan = await loadPlan(ctx, user._id, day);
    const { streak } = await loadHistory(ctx, user._id, day);
    const details = detailLoader(ctx);
    const nextUp = await Promise.all(
      (plan.focus?.remaining ?? []).slice(0, 3).map((ref) => details(ref)),
    );
    const upcoming = plan.tracked.filter((t) => !isDue(t.state, day)).map((t) => t.state.dueAt);

    return {
      recommendation: plan.recommendation,
      limits: {
        newPerDay: plan.settings.newPerDay,
        reviewsPerDay: plan.settings.reviewsPerDay,
      },
      due: { now: plan.due.length, total: plan.dueTotal },
      learn: {
        now: plan.newNow,
        pausedByBacklog: plan.backlog > plan.settings.reviewsPerDay,
      },
      weak: plan.weak.length,
      done: {
        reviews: plan.today?.reviews ?? 0,
        newLearned: plan.today?.newLearned ?? 0,
      },
      focus: plan.focus && {
        name: plan.focus.name,
        href: plan.focus.href,
        counts: plan.focus.counts,
        nextUp: nextUp.flatMap((d) => (d ? [{ key: d.key, name: d.name, href: d.href }] : [])),
      },
      learned: plan.tracked.length,
      mastered: plan.tracked.filter((t) => t.state.stage === "mastered").length,
      streak,
      nextDueAt: upcoming.length > 0 ? Math.min(...upcoming) : null,
    };
  },
});

/** Library: every published set and the user's own, with the same progress numbers. */
export const getLibrary = query({
  args: { day: dayValidator },
  handler: async (ctx, { day }) => {
    const user = await getIdentityUser(ctx);
    if (!user) return null;
    requireValidDay(day);

    const [tracked, settings, sets, customSets] = await Promise.all([
      loadTracked(ctx, user._id),
      loadSettings(ctx, user._id),
      loadPublishedSets(ctx),
      ctx.db
        .query("customAlgorithmSets")
        .withIndex("by_user", (q) => q.eq("userId", user._id))
        .collect(),
    ]);
    const starters = await loadStarterCases(ctx, sets);
    const focus = await resolveFocus(ctx, user._id, settings.focus, tracked, day);
    const byKey = new Map(tracked.map((t) => [t.key, t.state]));

    return {
      focus: focus?.focus ?? null,
      sets: sets.map((set) => {
        const starterIds = starters.get(set._id);
        const inSet = tracked.filter((t) => t.setId === set._id);
        return {
          _id: set._id,
          slug: setSlug(set),
          name: set.name,
          description: set.description,
          difficulty: set.difficulty,
          puzzle: set.puzzleType ?? "3x3x3",
          counts: countStates(
            set.caseCount,
            inSet.map((t) => t.state),
            day,
          ),
          starter: starterIds
            ? countStates(
                starterIds.size,
                inSet
                  .filter((t) => t.ref.kind === "case" && starterIds.has(t.ref.caseId))
                  .map((t) => t.state),
                day,
              )
            : null,
        };
      }),
      customSets: await Promise.all(
        customSets
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .map(async (set) => {
            const refs = await existingCustomSetRefs(ctx, set);
            return {
              _id: set._id,
              name: set.name,
              description: set.description,
              isPublic: set.isPublic,
              caseIds: set.caseIds,
              customAlgorithms: set.customAlgorithms ?? [],
              counts: countStates(
                refs.length,
                refs.flatMap((ref) => byKey.get(refKey(ref)) ?? []),
                day,
              ),
            };
          }),
      ),
    };
  },
});

function describeProgress(
  entry: Pick<TrackedAlgorithm, "row" | "state" | "speed">,
  day: TrainerDay,
) {
  const weakness = assessWeakness(entry.state, entry.speed);
  return {
    stage: entry.state.stage,
    dueAt: entry.state.dueAt,
    due: isDue(entry.state, day),
    canUndoKnown: canUndoKnown(entry.row),
    weakReason: weakness?.reason ?? null,
    weakKind: weakness?.kind ?? null,
  };
}

/** Set page. Public, because set pages are indexed; progress needs a session. */
export const getSet = query({
  args: { slug: v.string(), day: dayValidator },
  handler: async (ctx, { slug, day }) => {
    requireValidDay(day);
    const set = await ctx.db
      .query("algorithmSets")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .first();
    if (!set?.isPublished) return null;

    const cases = await ctx.db
      .query("algorithmCases")
      .withIndex("by_set_order", (q) => q.eq("setId", set._id))
      .collect();
    const user = await getIdentityUser(ctx);
    const tracked = user ? await loadTracked(ctx, user._id) : [];
    const focus = user
      ? await resolveFocus(
          ctx,
          user._id,
          (await loadSettings(ctx, user._id)).focus,
          tracked,
          day,
        )
      : null;
    const byKey = new Map(tracked.map((t) => [t.key, t]));

    return {
      set: {
        _id: set._id,
        slug,
        name: set.name,
        description: set.description,
        difficulty: set.difficulty,
        puzzle: set.puzzleType ?? "3x3x3",
      },
      signedIn: user !== null,
      focus: focus?.focus.kind === "set" && focus.focus.setId === set._id ? focus.focus : null,
      counts: countStates(
        cases.length,
        tracked.filter((t) => t.setId === set._id).map((t) => t.state),
        day,
      ),
      cases: cases.map((item) => {
        const entry = byKey.get(refKey({ kind: "case", caseId: item._id }));
        return {
          ...describeCase(slug, item),
          progress: entry ? describeProgress(entry, day) : null,
        };
      }),
    };
  },
});

export const getCase = query({
  args: { slug: v.string(), setSlug: v.optional(v.string()), day: dayValidator },
  handler: async (ctx, args) => {
    requireValidDay(args.day);
    const requested = args.setSlug
      ? await ctx.db
          .query("algorithmSets")
          .withIndex("by_slug", (q) => q.eq("slug", args.setSlug))
          .first()
      : null;
    const item = requested
      ? await ctx.db
          .query("algorithmCases")
          .withIndex("by_set_slug", (q) => q.eq("setId", requested._id).eq("slug", args.slug))
          .first()
      : await ctx.db
          .query("algorithmCases")
          .withIndex("by_slug", (q) => q.eq("slug", args.slug))
          .first();
    const set = item ? await ctx.db.get(item.setId) : null;
    if (!item || !set) return null;

    const [algorithms, siblings, user] = await Promise.all([
      ctx.db
        .query("algorithms")
        .withIndex("by_case", (q) => q.eq("caseId", item._id))
        .collect(),
      ctx.db
        .query("algorithmCases")
        .withIndex("by_set_order", (q) => q.eq("setId", set._id))
        .collect(),
      getIdentityUser(ctx),
    ]);
    // All of the user's progress, because recognition speed is judged against the set.
    const caseKey = refKey({ kind: "case", caseId: item._id });
    const entry = user
      ? ((await loadTracked(ctx, user._id)).find((t) => t.key === caseKey) ?? null)
      : null;
    const index = siblings.findIndex((s) => s._id === item._id);
    const neighbour = (offset: number) => {
      const sibling = siblings[index + offset];
      return sibling ? { name: sibling.caseName, slug: caseSlug(sibling) } : null;
    };

    return {
      case: {
        ...describeCase(setSlug(set), item),
        setupMoves: item.setupMoves,
        hints: item.recognition,
      },
      set: { slug: setSlug(set), name: set.name, puzzle: set.puzzleType ?? "3x3x3" },
      algorithms: algorithms.sort(
        (a, b) => Number(b.isDefault) - Number(a.isDefault) || b.popularity - a.popularity,
      ),
      position: { index, total: siblings.length, previous: neighbour(-1), next: neighbour(1) },
      progress: entry
        ? {
            ...describeProgress(entry, args.day),
            preferredAlgId: entry.row.preferredAlgId ?? null,
            recall: predictedRecall(entry.state, args.day.start),
            reviewCount: entry.state.reviewCount,
            lapseCount: entry.state.lapseCount,
            accuracyRate: entry.row.accuracyRate,
            stuck: assessWeakness(entry.state, entry.speed)?.stuck ?? false,
            executionTimes: entry.row.executionTimes,
            recognition: {
              medianMs: entry.speed?.medianMs ?? null,
              samples: entry.row.recallTimes?.length ?? 0,
              slow: entry.speed?.slow ?? false,
            },
          }
        : null,
    };
  },
});

export const getCustomSet = query({
  // A string, because it comes from the URL and may not be an id at all.
  args: { setId: v.string(), day: dayValidator },
  handler: async (ctx, args) => {
    requireValidDay(args.day);
    const id = ctx.db.normalizeId("customAlgorithmSets", args.setId);
    const set = id ? await ctx.db.get(id) : null;
    if (!set) return null;
    const user = await getIdentityUser(ctx);
    const isOwner = user?._id === set.userId;
    if (!isOwner && !set.isPublic) return null;

    const tracked = isOwner ? await loadTracked(ctx, set.userId) : [];
    const focus = isOwner
      ? await resolveFocus(
          ctx,
          set.userId,
          (await loadSettings(ctx, set.userId)).focus,
          tracked,
          args.day,
        )
      : null;
    const byKey = new Map(tracked.map((t) => [t.key, t]));
    const details = detailLoader(ctx);
    const items = (
      await Promise.all(
        customSetRefs(set).map(async (ref) => {
          const entry = byKey.get(refKey(ref));
          const detail = await details(ref, entry?.row.preferredAlgId);
          return (
            detail && { ...detail, progress: entry ? describeProgress(entry, args.day) : null }
          );
        }),
      )
    ).filter((item) => item !== null);

    return {
      _id: set._id,
      name: set.name,
      description: set.description ?? null,
      isPublic: set.isPublic,
      isOwner,
      isFocus: focus?.focus.kind === "custom" && focus.focus.customSetId === set._id,
      caseIds: set.caseIds,
      counts: countStates(
        items.length,
        items.flatMap((item) => byKey.get(item.key)?.state ?? []),
        args.day,
      ),
      items,
    };
  },
});

/**
 * Everything in a set, for saving to a file: a library set by slug, or a
 * custom set the caller may read. Uses the caller's chosen algorithms.
 */
export const getSetForExport = query({
  args: { setSlug: v.optional(v.string()), customSetId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await getIdentityUser(ctx);
    let name: string;
    let description: string | null;
    let refs: AlgorithmRef[];

    if (args.customSetId) {
      const id = ctx.db.normalizeId("customAlgorithmSets", args.customSetId);
      const set = id ? await ctx.db.get(id) : null;
      if (!set || (!set.isPublic && set.userId !== user?._id)) return null;
      name = set.name;
      description = set.description ?? null;
      refs = customSetRefs(set);
    } else {
      const set = await ctx.db
        .query("algorithmSets")
        .withIndex("by_slug", (q) => q.eq("slug", args.setSlug))
        .first();
      if (!args.setSlug || !set?.isPublished) return null;
      const cases = await ctx.db
        .query("algorithmCases")
        .withIndex("by_set_order", (q) => q.eq("setId", set._id))
        .collect();
      name = set.name;
      description = set.description;
      refs = cases.map((item) => ({ kind: "case" as const, caseId: item._id }));
    }

    const tracked = user ? await loadTracked(ctx, user._id) : [];
    const byKey = new Map(tracked.map((t) => [t.key, t]));
    const details = detailLoader(ctx);
    const algorithms = await Promise.all(
      refs.map(async (ref) => {
        const detail = await details(ref, byKey.get(refKey(ref))?.row.preferredAlgId);
        return (
          detail && {
            name: detail.name,
            notation: detail.notation,
            notes: detail.notes,
            setName: detail.setName,
            caseId: ref.kind === "case" ? ref.caseId : null,
          }
        );
      }),
    );
    return { name, description, algorithms: algorithms.filter((a) => a !== null) };
  },
});

/** Progress: what is slipping, what is coming, and how learning is going. */
export const getProgress = query({
  args: { day: dayValidator },
  handler: async (ctx, { day }) => {
    const user = await getIdentityUser(ctx);
    if (!user) return null;
    requireValidDay(day);

    const plan = await loadPlan(ctx, user._id, day);
    const history = await loadHistory(ctx, user._id, day);
    const sets = await loadPublishedSets(ctx);
    const details = detailLoader(ctx);

    const windowStart = shiftDayKey(day.key, 1 - RECALL_WINDOW_DAYS);
    const recent = history.rows.filter((r) => r.dayKey >= windowStart);
    const spacedReviews = recent.reduce((sum, r) => sum + r.spacedReviews, 0);
    const spacedCorrect = recent.reduce((sum, r) => sum + r.spacedCorrect, 0);

    const forecast = Array.from({ length: FORECAST_DAYS }, () => 0);
    for (const { state } of plan.tracked) {
      const offset = Math.max(0, Math.floor((state.dueAt - day.start) / DAY_MS));
      if (offset < FORECAST_DAYS) forecast[offset]++;
    }

    const weakest = await Promise.all(
      plan.weak.slice(0, 8).map(async (entry) => {
        const detail = await details(entry.ref, entry.row.preferredAlgId);
        return (
          detail && {
            key: entry.key,
            name: detail.name,
            setName: detail.setName,
            href: detail.href,
            reason: entry.weakness.reason,
            stuck: entry.weakness.stuck,
          }
        );
      }),
    );

    return {
      recommendation: plan.recommendation,
      learned: plan.tracked.length,
      mastered: plan.tracked.filter((t) => t.state.stage === "mastered").length,
      recall:
        spacedReviews > 0 ? { rate: spacedCorrect / spacedReviews, reviews: spacedReviews } : null,
      streak: history.streak,
      forecast,
      weakTotal: plan.weak.length,
      weakest: weakest.filter((w) => w !== null),
      milestones: plan.tracked.map(({ row }) => ({
        learnedAt: row.firstLearnedAt,
        masteredAt: row.masteredAt ?? null,
      })),
      activity: history.rows.map((r) => ({
        date: r.dayKey,
        count: r.reviews + r.newLearned,
      })),
      sets: sets.flatMap((set) => {
        const states = plan.tracked.filter((t) => t.setId === set._id).map((t) => t.state);
        return states.length > 0
          ? [
              {
                _id: set._id,
                name: set.name,
                slug: setSlug(set),
                counts: countStates(set.caseCount, states, day),
              },
            ]
          : [];
      }),
    };
  },
});

/** The algorithms for one practice session, in order. */
export const getPracticeQueue = query({
  args: {
    mode: practiceModeValidator,
    day: dayValidator,
    setSlug: v.optional(v.string()),
    // Strings, because these come from the URL.
    customSetId: v.optional(v.string()),
    caseIds: v.optional(v.array(v.string())),
    /** Review past the daily limit, because the user asked to. */
    ignoreLimit: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await getIdentityUser(ctx);
    if (!user) return null;
    requireValidDay(args.day);

    const plan = await loadPlan(ctx, user._id, args.day);
    const byKey = new Map(plan.tracked.map((t) => [t.key, t]));
    const customId = args.customSetId
      ? ctx.db.normalizeId("customAlgorithmSets", args.customSetId)
      : null;
    const customSet = customId ? await ctx.db.get(customId) : null;
    const ownCustomSet = customSet?.userId === user._id ? customSet : null;
    const mostAtRiskFirst = (entries: TrackedAlgorithm[]) =>
      [...entries]
        .sort(
          (a, b) =>
            predictedRecall(a.state, args.day.start) - predictedRecall(b.state, args.day.start),
        )
        .map((t) => t.ref);

    let refs: AlgorithmRef[] = [];
    let scope: string | null = null;
    switch (args.mode) {
      case "due":
        refs = (args.ignoreLimit ? selectDue(plan.tracked, args.day, Infinity) : plan.due).map(
          (t) => t.ref,
        );
        break;
      case "learn":
        refs = (plan.focus?.remaining ?? []).slice(0, plan.newNow);
        scope = plan.focus?.name ?? null;
        break;
      case "weak":
        refs = plan.weak.map((t) => t.ref);
        break;
      case "revision":
        if (ownCustomSet) {
          refs = mostAtRiskFirst(
            customSetRefs(ownCustomSet).flatMap((ref) => byKey.get(refKey(ref)) ?? []),
          );
          scope = ownCustomSet.name;
        } else if (args.setSlug) {
          const set = await ctx.db
            .query("algorithmSets")
            .withIndex("by_slug", (q) => q.eq("slug", args.setSlug))
            .first();
          refs = set ? mostAtRiskFirst(plan.tracked.filter((t) => t.setId === set._id)) : [];
          scope = set?.name ?? null;
        }
        break;
      case "custom":
        if (ownCustomSet) {
          refs = customSetRefs(ownCustomSet);
          scope = ownCustomSet.name;
        } else {
          const ids = (args.caseIds ?? [])
            .slice(0, MAX_CUSTOM_SELECTION)
            .flatMap((raw) => ctx.db.normalizeId("algorithmCases", raw) ?? []);
          refs = [...new Set(ids)].map((caseId) => ({ kind: "case" as const, caseId }));
        }
        break;
    }

    const details = detailLoader(ctx);
    const items = await Promise.all(
      refs.map(async (ref) => {
        const entry = byKey.get(refKey(ref));
        const detail = await details(ref, entry?.row.preferredAlgId);
        return detail && { ...detail, state: entry?.state ?? null };
      }),
    );
    const remaining = plan.focus?.remaining.length ?? 0;
    return {
      scope,
      items: items.filter((item) => item !== null),
      /** Due, but over today's limit. */
      heldBack: plan.dueTotal - plan.due.length,
      /** Why there is nothing new to learn, when there isn't. */
      learnBlockedBy:
        plan.newNow > 0
          ? null
          : remaining === 0
            ? ("finished" as const)
            : plan.backlog > plan.settings.reviewsPerDay
              ? ("backlog" as const)
              : ("limit" as const),
    };
  },
});

/** New algorithms carried in the offline pack: a few days of Learn New. */
const OFFLINE_NEW_ITEMS = 30;
const MAX_OFFLINE_CUSTOM_SETS = 50;

/**
 * Everything practice needs without a connection: the user's algorithms with
 * their memory state, the next ones to learn, limits and today's counts. The
 * client stores it and builds practice queues from it offline with the same
 * rules as getPracticeQueue (lib/algorithms/offline-queue.ts).
 */
export const getOfflinePack = query({
  args: { day: dayValidator },
  handler: async (ctx, { day }) => {
    const user = await getIdentityUser(ctx);
    if (!user) return null;
    requireValidDay(day);

    const plan = await loadPlan(ctx, user._id, day);
    const details = detailLoader(ctx);
    const tracked = await Promise.all(
      plan.tracked.map(async (t) => {
        const detail = await details(t.ref, t.row.preferredAlgId);
        return detail && { ...detail, state: t.state, speed: t.speed };
      }),
    );
    const upcoming = await Promise.all(
      (plan.focus?.remaining ?? []).slice(0, OFFLINE_NEW_ITEMS).map((ref) => details(ref)),
    );
    const customSets = await ctx.db
      .query("customAlgorithmSets")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .take(MAX_OFFLINE_CUSTOM_SETS);

    return {
      builtFor: day,
      limits: {
        newPerDay: plan.settings.newPerDay,
        reviewsPerDay: plan.settings.reviewsPerDay,
      },
      today: {
        limitedReviews: plan.today?.limitedReviews ?? 0,
        newLearned: plan.today?.newLearned ?? 0,
      },
      tracked: tracked.filter((t) => t !== null),
      focus: plan.focus
        ? {
            name: plan.focus.name,
            remaining: plan.focus.remaining.length,
            upcoming: upcoming.filter((d) => d !== null),
          }
        : null,
      customSets: customSets.map((set) => ({
        id: set._id as string,
        name: set.name,
        keys: customSetRefs(set).map(refKey),
      })),
    };
  },
});

/** Reviews due now or within a day, for the notification centre. */
export const getReviewNotifications = query({
  args: {},
  handler: async (ctx) => {
    const user = await getIdentityUser(ctx);
    if (!user) return [];
    const rows = await ctx.db
      .query("userAlgorithmProgress")
      .withIndex("by_user_next_review", (q) =>
        q.eq("userId", user._id).lte("nextReviewDate", Date.now() + DAY_MS),
      )
      .take(100);
    const dismissed = new Map(
      (user.dismissedNotifications ?? []).map((d) => [d.progressId, d.dismissedAt]),
    );
    const details = detailLoader(ctx);
    const items = await Promise.all(
      rows.map(async (row) => {
        // A dismissal covers one scheduled review, not the algorithm forever.
        if ((dismissed.get(row._id) ?? 0) > row.lastReviewedAt) return null;
        const ref = row.learningStage === "new" ? null : progressRef(row);
        const detail = ref ? await details(ref, row.preferredAlgId) : null;
        return (
          detail && {
            progressId: row._id,
            name: detail.name,
            setName: detail.setName,
            href: detail.href,
            stage: row.learningStage,
            dueAt: row.nextReviewDate,
          }
        );
      }),
    );
    return items.filter((item) => item !== null);
  },
});

export const getDueCount = query({
  args: {},
  handler: async (ctx) => {
    const user = await getIdentityUser(ctx);
    if (!user) return 0;
    const rows = await ctx.db
      .query("userAlgorithmProgress")
      .withIndex("by_user_next_review", (q) =>
        q.eq("userId", user._id).lte("nextReviewDate", Date.now()),
      )
      .collect();
    return rows.filter((row) => row.learningStage !== "new").length;
  },
});

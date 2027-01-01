/**
 * The server half of the timer's offline outbox (lib/offline/).
 *
 * The client records every solve locally first and uploads pending operations
 * here in order. Each operation is answered on its own, so one bad op never
 * blocks or rolls back the rest of the batch, and every operation is safe to
 * send twice:
 *
 * - create: keyed by `clientSolveId`; a retry returns the row it made before.
 * - update / delete: target a solve by `clientSolveId` or server id; a solve
 *   that no longer exists is reported `gone`, which satisfies a delete and
 *   makes an edit moot.
 *
 * Nothing the user recorded is dropped. A create whose session was deleted on
 * another device lands in a "Recovered offline solves" session instead.
 */
import { v } from "convex/values";
import { mutation, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { requireSyncUser } from "./auth";
import { normalizeEventId } from "../lib/cubing/events";
import { solveFinalTime } from "../lib/cubing/penalty";
import {
  MAX_SYNC_BATCH,
  RECOVERED_SESSION_NAME,
  clampSolvedAt,
  isValidClientId,
  isValidSolveTime,
} from "../lib/offline/sync-rules";

const penaltyValidator = v.union(
  v.literal("none"),
  v.literal("+2"),
  v.literal("DNF"),
);
const mbldValidator = v.object({ solved: v.number(), attempted: v.number() });
const targetValidator = v.object({
  clientSolveId: v.optional(v.string()),
  solveId: v.optional(v.id("solves")),
});

const createOp = v.object({
  kind: v.literal("create"),
  opId: v.string(),
  clientSolveId: v.string(),
  sessionId: v.id("sessions"),
  event: v.string(),
  scramble: v.string(),
  time: v.number(),
  penalty: penaltyValidator,
  inspectionPenalty: v.optional(penaltyValidator),
  mbld: v.optional(mbldValidator),
  comment: v.optional(v.string()),
  tags: v.optional(v.array(v.string())),
  splits: v.optional(v.array(v.object({ phase: v.string(), time: v.number() }))),
  splitMethod: v.optional(v.string()),
  timerMode: v.optional(
    v.union(v.literal("normal"), v.literal("manual"), v.literal("stackmat")),
  ),
  solvedAt: v.number(),
});

const updateOp = v.object({
  kind: v.literal("update"),
  opId: v.string(),
  target: targetValidator,
  time: v.optional(v.number()),
  penalty: v.optional(penaltyValidator),
  inspectionPenalty: v.optional(penaltyValidator),
  comment: v.optional(v.string()),
  tags: v.optional(v.array(v.string())),
});

const deleteOp = v.object({
  kind: v.literal("delete"),
  opId: v.string(),
  target: targetValidator,
});

export type SyncOpStatus =
  | "applied"
  | "duplicate"
  | "recovered"
  | "gone"
  | "rejected";

export interface SyncOpResult {
  opId: string;
  status: SyncOpStatus;
  solveId?: Id<"solves">;
  /** Present for `rejected`: why, in words a person can act on. */
  reason?: string;
}

/** Running totals, written once at the end of the batch. */
interface BatchEffects {
  sessionDeltas: Map<Id<"sessions">, number>;
  events: Set<string>;
}

async function findByClientId(
  ctx: MutationCtx,
  userId: Id<"users">,
  clientSolveId: string,
) {
  return await ctx.db
    .query("solves")
    .withIndex("by_user_client_solve_id", (q) =>
      q.eq("userId", userId).eq("clientSolveId", clientSolveId),
    )
    .first();
}

/** The caller's solve behind a target, or null when it is gone or not theirs. */
async function resolveTarget(
  ctx: MutationCtx,
  userId: Id<"users">,
  target: { clientSolveId?: string; solveId?: Id<"solves"> },
): Promise<Doc<"solves"> | null> {
  if (target.solveId) {
    const solve = await ctx.db.get(target.solveId);
    // Someone else's solve is reported exactly like a missing one.
    if (solve && solve.userId === userId) return solve;
  }
  if (target.clientSolveId && isValidClientId(target.clientSolveId)) {
    return await findByClientId(ctx, userId, target.clientSolveId);
  }
  return null;
}

/** The session a recovered solve goes into, created on first use. */
async function recoveredSession(
  ctx: MutationCtx,
  userId: Id<"users">,
  event: string,
  now: number,
): Promise<Id<"sessions">> {
  const candidates = await ctx.db
    .query("sessions")
    .withIndex("by_user_event", (q) => q.eq("userId", userId).eq("event", event))
    .take(200);
  const existing = candidates.find((s) => s.name === RECOVERED_SESSION_NAME);
  if (existing) return existing._id;
  return await ctx.db.insert("sessions", {
    userId,
    name: RECOVERED_SESSION_NAME,
    event,
    description: "Solves recorded offline after their session was deleted",
    createdAt: now,
    updatedAt: now,
    isActive: false,
    solveCount: 0,
  });
}

function bump(effects: BatchEffects, sessionId: Id<"sessions">, by: number) {
  effects.sessionDeltas.set(
    sessionId,
    (effects.sessionDeltas.get(sessionId) ?? 0) + by,
  );
}

async function applyCreate(
  ctx: MutationCtx,
  user: Doc<"users">,
  op: typeof createOp.type,
  now: number,
  effects: BatchEffects,
): Promise<SyncOpResult> {
  if (!isValidClientId(op.clientSolveId)) {
    return { opId: op.opId, status: "rejected", reason: "Invalid solve id" };
  }
  if (!isValidSolveTime(op.time)) {
    return { opId: op.opId, status: "rejected", reason: "Invalid solve time" };
  }

  const duplicate = await findByClientId(ctx, user._id, op.clientSolveId);
  if (duplicate) {
    return { opId: op.opId, status: "duplicate", solveId: duplicate._id };
  }

  const event = normalizeEventId(op.event);
  const session = await ctx.db.get(op.sessionId);
  const sessionOwned = session !== null && session.userId === user._id;
  const sessionId = sessionOwned
    ? op.sessionId
    : await recoveredSession(ctx, user._id, event, now);
  if (!sessionOwned) {
    console.warn("session_missing_recovered", { clientSolveId: op.clientSolveId });
  }

  const solvedAt = clampSolvedAt(op.solvedAt, now);
  if (solvedAt !== op.solvedAt) {
    console.warn("solve_time_clamped", { sent: op.solvedAt, stored: solvedAt });
  }

  const solveId = await ctx.db.insert("solves", {
    userId: user._id,
    sessionId,
    event,
    scramble: op.scramble,
    time: op.time,
    penalty: op.penalty,
    inspectionPenalty: op.inspectionPenalty,
    mbld: op.mbld,
    // The server is the source of truth for the final time
    finalTime: solveFinalTime(op),
    comment: op.comment,
    tags: op.tags,
    splits: op.splits,
    splitMethod: op.splitMethod,
    timerMode: op.timerMode,
    clientSolveId: op.clientSolveId,
    solveDate: solvedAt,
    createdAt: now,
  });
  bump(effects, sessionId, 1);
  effects.events.add(event);
  return {
    opId: op.opId,
    status: sessionOwned ? "applied" : "recovered",
    solveId,
  };
}

async function applyUpdate(
  ctx: MutationCtx,
  user: Doc<"users">,
  op: typeof updateOp.type,
  effects: BatchEffects,
): Promise<SyncOpResult> {
  const solve = await resolveTarget(ctx, user._id, op.target);
  if (!solve) return { opId: op.opId, status: "gone" };
  if (op.time !== undefined && !isValidSolveTime(op.time)) {
    return { opId: op.opId, status: "rejected", reason: "Invalid solve time" };
  }

  const { kind: _kind, opId: _opId, target: _target, ...updates } = op;
  const resultChanged =
    updates.time !== undefined ||
    updates.penalty !== undefined ||
    updates.inspectionPenalty !== undefined;

  await ctx.db.patch(solve._id, {
    ...updates,
    ...(resultChanged
      ? {
          finalTime: solveFinalTime({
            time: updates.time ?? solve.time,
            penalty: updates.penalty ?? solve.penalty,
            inspectionPenalty: updates.inspectionPenalty ?? solve.inspectionPenalty,
            mbld: solve.mbld,
          }),
        }
      : {}),
  });
  if (resultChanged) effects.events.add(solve.event);
  return { opId: op.opId, status: "applied", solveId: solve._id };
}

async function applyDelete(
  ctx: MutationCtx,
  user: Doc<"users">,
  op: typeof deleteOp.type,
  effects: BatchEffects,
): Promise<SyncOpResult> {
  const solve = await resolveTarget(ctx, user._id, op.target);
  if (!solve) return { opId: op.opId, status: "gone" };
  await ctx.db.delete(solve._id);
  bump(effects, solve.sessionId, -1);
  effects.events.add(solve.event);
  return { opId: op.opId, status: "applied", solveId: solve._id };
}

/**
 * Applies a batch of outbox operations, in order, for the signed-in user.
 * Returns one result per operation, in the same order.
 */
export const pushSolveOps = mutation({
  args: {
    ops: v.array(v.union(createOp, updateOp, deleteOp)),
    /** Whose outbox this is; refused if someone else is signed in. */
    owner: v.optional(v.id("users")),
  },
  handler: async (ctx, { ops, owner }): Promise<SyncOpResult[]> => {
    const user = await requireSyncUser(ctx, owner);
    if (ops.length > MAX_SYNC_BATCH) {
      throw new Error(`Send at most ${MAX_SYNC_BATCH} operations at a time`);
    }

    const now = Date.now();
    const effects: BatchEffects = { sessionDeltas: new Map(), events: new Set() };
    const results: SyncOpResult[] = [];

    for (const op of ops) {
      if (op.kind === "create") {
        results.push(await applyCreate(ctx, user, op, now, effects));
      } else if (op.kind === "update") {
        results.push(await applyUpdate(ctx, user, op, effects));
      } else {
        results.push(await applyDelete(ctx, user, op, effects));
      }
    }

    for (const [sessionId, delta] of effects.sessionDeltas) {
      const session = await ctx.db.get(sessionId);
      if (!session) continue;
      await ctx.db.patch(sessionId, {
        solveCount: Math.max(0, session.solveCount + delta),
        updatedAt: now,
      });
    }
    for (const event of effects.events) {
      await ctx.scheduler.runAfter(0, internal.users.recalculateUserEventStats, {
        userId: user._id,
        event,
      });
    }

    const duplicates = results.filter((r) => r.status === "duplicate").length;
    if (duplicates > 0) console.info("solve_duplicate_ignored", { count: duplicates });
    return results;
  },
});

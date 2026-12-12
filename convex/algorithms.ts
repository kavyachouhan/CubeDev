import { v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { getIdentityUser, requireMatchingUser, requireUser } from "./auth";
import { findProgress, resolveAlgorithm } from "./trainerModel";

/*
 * Custom algorithm sets. Learning and scheduling live in trainer.ts; a custom
 * set only decides which algorithms belong together.
 */

type CustomAlgorithm = NonNullable<Doc<"customAlgorithmSets">["customAlgorithms"]>[number];

const MAX_NAME = 100;
const MAX_TEXT = 500;
const MAX_ALGORITHMS = 600;

async function requireCustomSetOwner(ctx: MutationCtx, setId: Id<"customAlgorithmSets">) {
  const set = await ctx.db.get(setId);
  if (!set) throw new Error("Custom set not found");
  await requireMatchingUser(ctx, set.userId);
  return set;
}

function requireText(value: string, label: string, max: number): string {
  const text = value.trim();
  if (!text) throw new Error(`${label} is required`);
  if (text.length > max) throw new Error(`${label} must be ${max} characters or fewer`);
  return text;
}

function optionalText(value: string | undefined, label: string): string | undefined {
  return value?.trim() ? requireText(value, label, MAX_TEXT) : undefined;
}

function newCustomAlgorithm(
  input: { name: string; notation: string; notes?: string },
  now: number,
): CustomAlgorithm {
  return {
    id: `custom_${now}_${Math.random().toString(36).slice(2, 11)}`,
    name: requireText(input.name, "Algorithm name", MAX_NAME),
    notation: requireText(input.notation, "Notation", MAX_TEXT),
    notes: optionalText(input.notes, "Notes"),
    createdAt: now,
  };
}

function requireRoom(total: number) {
  if (total > MAX_ALGORITHMS) {
    throw new Error(`A set can hold up to ${MAX_ALGORITHMS} algorithms`);
  }
}

/** Keeps ids of cases that exist, without duplicates. */
async function existingCaseIds(ctx: MutationCtx, raw: string[]) {
  const ids = new Set<Id<"algorithmCases">>();
  for (const value of raw) {
    const id = ctx.db.normalizeId("algorithmCases", value);
    if (id && (await ctx.db.get(id))) ids.add(id);
  }
  return [...ids];
}

async function deleteCustomProgress(
  ctx: MutationCtx,
  set: Doc<"customAlgorithmSets">,
  algorithmId: string,
) {
  const row = await findProgress(ctx, set.userId, {
    kind: "custom",
    customSetId: set._id,
    algorithmId,
  });
  if (row) await ctx.db.delete(row._id);
}

/** Catalogue cases to choose from when adding to a custom set. */
export const getAllCasesForCustomSets = query({
  args: {},
  handler: async (ctx) => {
    const sets = await ctx.db
      .query("algorithmSets")
      .withIndex("by_published", (q) => q.eq("isPublished", true))
      .collect();
    const bySet = await Promise.all(
      sets
        .sort((a, b) => a.order - b.order)
        .map(async (set) => {
          const cases = await ctx.db
            .query("algorithmCases")
            .withIndex("by_set_order", (q) => q.eq("setId", set._id))
            .collect();
          return await Promise.all(
            cases.map(async (item) => ({
              _id: item._id,
              caseName: item.caseName,
              setId: set._id,
              setName: set.name,
              defaultAlgorithm:
                (await resolveAlgorithm(ctx, item._id))?.notation ?? item.setupMoves,
              difficulty: item.difficulty,
            })),
          );
        }),
    );
    return bySet.flat();
  },
});

/** The user's sets, for "Add to set" menus. */
export const listCustomSets = query({
  args: {},
  handler: async (ctx) => {
    const user = await getIdentityUser(ctx);
    if (!user) return [];
    const sets = await ctx.db
      .query("customAlgorithmSets")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .collect();
    return sets
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((set) => ({ _id: set._id, name: set.name }));
  },
});

export const createCustomSet = mutation({
  args: {
    name: v.string(),
    description: v.optional(v.string()),
    caseIds: v.array(v.id("algorithmCases")),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    requireRoom(args.caseIds.length);
    const now = Date.now();
    return await ctx.db.insert("customAlgorithmSets", {
      userId: user._id,
      name: requireText(args.name, "Set name", MAX_NAME),
      description: optionalText(args.description, "Description"),
      caseIds: await existingCaseIds(ctx, args.caseIds),
      isPublic: false,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const updateCustomSet = mutation({
  args: {
    setId: v.id("customAlgorithmSets"),
    name: v.string(),
    description: v.string(),
    isPublic: v.boolean(),
  },
  handler: async (ctx, { setId, name, description, isPublic }) => {
    await requireCustomSetOwner(ctx, setId);
    await ctx.db.patch(setId, {
      name: requireText(name, "Set name", MAX_NAME),
      description: optionalText(description, "Description"),
      isPublic,
      updatedAt: Date.now(),
    });
  },
});

/** Deletes the set and its user-written algorithms. Catalogue progress is kept. */
export const deleteCustomSet = mutation({
  args: { setId: v.id("customAlgorithmSets") },
  handler: async (ctx, { setId }) => {
    const set = await requireCustomSetOwner(ctx, setId);
    for (const algorithm of set.customAlgorithms ?? []) {
      await deleteCustomProgress(ctx, set, algorithm.id);
    }
    await ctx.db.delete(setId);
  },
});

export const addCasesToCustomSet = mutation({
  args: {
    setId: v.id("customAlgorithmSets"),
    caseIds: v.array(v.id("algorithmCases")),
  },
  handler: async (ctx, { setId, caseIds }) => {
    const set = await requireCustomSetOwner(ctx, setId);
    const merged = [...new Set([...set.caseIds, ...(await existingCaseIds(ctx, caseIds))])];
    requireRoom(merged.length + (set.customAlgorithms?.length ?? 0));
    await ctx.db.patch(setId, { caseIds: merged, updatedAt: Date.now() });
    return { added: merged.length - set.caseIds.length };
  },
});

export const removeCaseFromCustomSet = mutation({
  args: {
    setId: v.id("customAlgorithmSets"),
    caseId: v.id("algorithmCases"),
  },
  handler: async (ctx, { setId, caseId }) => {
    const set = await requireCustomSetOwner(ctx, setId);
    await ctx.db.patch(setId, {
      caseIds: set.caseIds.filter((id) => id !== caseId),
      updatedAt: Date.now(),
    });
  },
});

const importedAlgorithm = v.object({
  id: v.optional(v.string()),
  name: v.string(),
  notation: v.string(),
  notes: v.optional(v.string()),
  createdAt: v.optional(v.number()),
});

/** Creates a set from a parsed file; see lib/algorithms/import-set.ts. */
export const importCustomSet = mutation({
  args: {
    data: v.object({
      name: v.string(),
      description: v.optional(v.string()),
      caseIds: v.array(v.string()),
      customAlgorithms: v.optional(v.array(importedAlgorithm)),
      exportedAt: v.optional(v.string()),
      version: v.optional(v.string()),
    }),
  },
  handler: async (ctx, { data }) => {
    const user = await requireUser(ctx);
    const now = Date.now();
    const custom = data.customAlgorithms ?? [];
    requireRoom(data.caseIds.length + custom.length);
    const caseIds = await existingCaseIds(ctx, data.caseIds);
    const setId = await ctx.db.insert("customAlgorithmSets", {
      userId: user._id,
      name: requireText(data.name, "Set name", MAX_NAME),
      description: optionalText(data.description, "Description"),
      caseIds,
      // New ids, so a set imported twice doesn't share progress with itself.
      customAlgorithms: custom.map((a) => newCustomAlgorithm(a, now)),
      isPublic: false,
      createdAt: now,
      updatedAt: now,
    });
    return { setId, skipped: new Set(data.caseIds).size - caseIds.length };
  },
});

/** Saves someone's public set as the user's own, with its own progress. */
export const copyCustomSet = mutation({
  args: { setId: v.id("customAlgorithmSets") },
  handler: async (ctx, { setId }) => {
    const user = await requireUser(ctx);
    const set = await ctx.db.get(setId);
    if (!set || (!set.isPublic && set.userId !== user._id)) {
      throw new Error("Custom set not found");
    }
    const now = Date.now();
    return await ctx.db.insert("customAlgorithmSets", {
      userId: user._id,
      name: set.name,
      description: set.description,
      caseIds: set.caseIds,
      customAlgorithms: set.customAlgorithms?.map((a) => newCustomAlgorithm(a, now)),
      isPublic: false,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const addCustomAlgorithmToSet = mutation({
  args: {
    setId: v.id("customAlgorithmSets"),
    name: v.string(),
    notation: v.string(),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, { setId, ...input }) => {
    const set = await requireCustomSetOwner(ctx, setId);
    const now = Date.now();
    const algorithm = newCustomAlgorithm(input, now);
    const customAlgorithms = [...(set.customAlgorithms ?? []), algorithm];
    requireRoom(set.caseIds.length + customAlgorithms.length);
    await ctx.db.patch(setId, { customAlgorithms, updatedAt: now });
    return algorithm.id;
  },
});

export const updateCustomAlgorithmInSet = mutation({
  args: {
    setId: v.id("customAlgorithmSets"),
    algorithmId: v.string(),
    name: v.string(),
    notation: v.string(),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, { setId, algorithmId, name, notation, notes }) => {
    const set = await requireCustomSetOwner(ctx, setId);
    const algorithms = set.customAlgorithms ?? [];
    if (!algorithms.some((a) => a.id === algorithmId)) {
      throw new Error("Algorithm not found in set");
    }
    const changes = {
      name: requireText(name, "Algorithm name", MAX_NAME),
      notation: requireText(notation, "Notation", MAX_TEXT),
      notes: optionalText(notes, "Notes"),
    };
    await ctx.db.patch(setId, {
      customAlgorithms: algorithms.map((a) => (a.id === algorithmId ? { ...a, ...changes } : a)),
      updatedAt: Date.now(),
    });
  },
});

export const removeCustomAlgorithmFromSet = mutation({
  args: {
    setId: v.id("customAlgorithmSets"),
    algorithmId: v.string(),
  },
  handler: async (ctx, { setId, algorithmId }) => {
    const set = await requireCustomSetOwner(ctx, setId);
    await ctx.db.patch(setId, {
      customAlgorithms: (set.customAlgorithms ?? []).filter((a) => a.id !== algorithmId),
      updatedAt: Date.now(),
    });
    await deleteCustomProgress(ctx, set, algorithmId);
  },
});

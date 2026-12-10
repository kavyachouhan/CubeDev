import { v } from "convex/values";

/*
 * Convex validators mirroring lib/feedback/types.ts. Shape is enforced here;
 * business rules (unique ids, option membership, ranges) are enforced by
 * lib/feedback/validation.ts in each mutation.
 */

export const fieldTypeValidator = v.union(
  v.literal("short_text"),
  v.literal("long_text"),
  v.literal("select"),
  v.literal("radio"),
  v.literal("checkbox"),
  v.literal("boolean"),
  v.literal("rating"),
  v.literal("scale"),
);

export const fieldValidator = v.object({
  id: v.string(),
  type: fieldTypeValidator,
  label: v.string(),
  helpText: v.optional(v.string()),
  placeholder: v.optional(v.string()),
  required: v.boolean(),
  options: v.optional(v.array(v.object({ value: v.string(), label: v.string() }))),
  min: v.optional(v.number()),
  max: v.optional(v.number()),
  minLabel: v.optional(v.string()),
  maxLabel: v.optional(v.string()),
  maxLength: v.optional(v.number()),
});

export const targetingValidator = v.object({
  audience: v.union(v.literal("all"), v.literal("signed_in"), v.literal("signed_out")),
  includeRoutes: v.array(v.string()),
  excludeRoutes: v.array(v.string()),
});

export const scheduleValidator = v.object({
  startsAt: v.optional(v.number()),
  endsAt: v.optional(v.number()),
});

export const displayValidator = v.object({
  mode: v.union(v.literal("prompt"), v.literal("passive"), v.literal("both")),
  delaySeconds: v.number(),
  minPageViews: v.number(),
  dismissCooldownDays: v.number(),
  maxDismissals: v.number(),
  afterSubmit: v.union(v.literal("never_again"), v.literal("cooldown")),
  resubmitCooldownDays: v.number(),
  // Optional so forms saved before placements existed stay valid.
  placements: v.optional(
    v.object({
      header: v.boolean(),
      sidebar: v.boolean(),
      userMenu: v.boolean(),
      footer: v.boolean(),
    }),
  ),
  entryLabel: v.optional(v.string()),
});

export const formStatusValidator = v.union(
  v.literal("draft"),
  v.literal("active"),
  v.literal("inactive"),
);

export const answerValueValidator = v.union(
  v.string(),
  v.number(),
  v.boolean(),
  v.array(v.string()),
);

export const answersValidator = v.record(v.string(), answerValueValidator);

export const reviewStatusValidator = v.union(
  v.literal("new"),
  v.literal("reviewed"),
  v.literal("archived"),
);

/** Editable form configuration (what the admin editor sends). */
export const formConfigFields = {
  slug: v.string(),
  name: v.string(),
  title: v.string(),
  description: v.optional(v.string()),
  successMessage: v.string(),
  status: formStatusValidator,
  priority: v.number(),
  fields: v.array(fieldValidator),
  targeting: targetingValidator,
  schedule: scheduleValidator,
  display: displayValidator,
};

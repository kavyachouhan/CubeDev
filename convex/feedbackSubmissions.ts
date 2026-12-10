import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { getOptionalUser } from "./auth";
import { answersValidator } from "./feedbackValidators";
import { upsertPromptState } from "./feedbackForms";
import { cleanAnswers, validateAnswers } from "../lib/feedback/validation";
import { getFormLifecycle } from "../lib/feedback/lifecycle";
import { audienceMatches, isBlockedBySubmission } from "../lib/feedback/eligibility";
import { DAY_MS } from "../lib/feedback/types";

/** Signed-in users may submit a given form at most once per this window. */
export const MIN_RESUBMIT_MS = DAY_MS;
const META_MAX = 300;

/**
 * Submit answers to a form. The server is the authority: the form must be
 * live, the caller must be in its audience, every answer must validate
 * against the form's fields, and a signed-in user must respect the form's
 * after-submit rule.
 */
export const submit = mutation({
  args: {
    formId: v.id("feedbackForms"),
    answers: answersValidator,
    route: v.optional(v.string()),
    userAgent: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const form = await ctx.db.get(args.formId);
    const now = Date.now();
    if (!form || getFormLifecycle(form, now) !== "active") {
      throw new Error("This form is no longer accepting responses");
    }

    const user = await getOptionalUser(ctx);
    if (!audienceMatches(form.targeting.audience, !!user)) {
      throw new Error(
        form.targeting.audience === "signed_in"
          ? "Sign in to send this feedback"
          : "This form is not available for your account",
      );
    }

    const errors = validateAnswers(form.fields, args.answers);
    const first = Object.entries(errors)[0];
    if (first) {
      const [fieldId, message] = first;
      const label = form.fields.find((f) => f.id === fieldId)?.label;
      throw new Error(label ? `${label}: ${message}` : message);
    }

    if (user) {
      const last = await ctx.db
        .query("feedbackResponses")
        .withIndex("by_user_form", (q) => q.eq("userId", user._id).eq("formId", form._id))
        .order("desc")
        .first();
      if (last) {
        if (now - last.createdAt < MIN_RESUBMIT_MS) {
          throw new Error("You've already sent this feedback recently. Thank you!");
        }
        if (isBlockedBySubmission(form.display, { dismissCount: 0, submittedAt: last.createdAt }, now)) {
          throw new Error("You've already sent this feedback. Thank you!");
        }
      }
    }

    const responseId = await ctx.db.insert("feedbackResponses", {
      userId: user?._id,
      // Kept for the legacy indexes and admin views that group by type.
      surveyType: form.legacySurveyType ?? form.slug,
      surveyVersion: String(form.version),
      formId: form._id,
      formVersion: form.version,
      answers: cleanAnswers(form.fields, args.answers),
      route: args.route?.slice(0, META_MAX),
      userAgent: args.userAgent?.slice(0, META_MAX),
      reviewStatus: "new",
      createdAt: now,
    });

    await ctx.db.patch(form._id, {
      responseCount: form.responseCount + 1,
      lastResponseAt: now,
    });
    if (user) {
      await upsertPromptState(ctx, user._id, form._id, (s) => ({ ...s, submittedAt: now }));
    }

    return { responseId, successMessage: form.successMessage };
  },
});

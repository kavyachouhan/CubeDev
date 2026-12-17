import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import {
  ALGORITHM_TRAINER_ARTICLES,
  FEATURE_TOURS_ARTICLE,
  type HelpArticle,
} from "./helpContent/algorithmTrainer";

/*
 * Brings a live Help Center up to date with the articles in helpContent/.
 *
 *   npx convex run helpMigrations:updateTrainerArticles
 *
 * Articles are matched by slug, so links keep working, and views, votes and
 * published state are kept. An article edited in the admin console is left
 * alone and listed under `skipped`; pass '{"force":true}' to replace it too.
 */

const ARTICLES: Array<{ categorySlug: string; article: HelpArticle }> = [
  ...ALGORITHM_TRAINER_ARTICLES.map((article) => ({
    categorySlug: "algorithm-trainer",
    article,
  })),
  { categorySlug: "getting-started", article: FEATURE_TOURS_ARTICLE },
];

export const updateTrainerArticles = internalMutation({
  args: { force: v.optional(v.boolean()) },
  handler: async (ctx, { force = false }) => {
    const now = Date.now();
    const result = {
      created: [] as string[],
      updated: [] as string[],
      unchanged: [] as string[],
      skipped: [] as string[],
    };

    for (const { categorySlug, article } of ARTICLES) {
      const existing = await ctx.db
        .query("faqArticles")
        .withIndex("by_slug", (q) => q.eq("slug", article.slug))
        .first();

      if (!existing) {
        const category = await ctx.db
          .query("faqCategories")
          .withIndex("by_slug", (q) => q.eq("slug", categorySlug))
          .first();
        if (!category) {
          result.skipped.push(`${article.slug} (no "${categorySlug}" category)`);
          continue;
        }
        await ctx.db.insert("faqArticles", {
          ...article,
          categoryId: category._id,
          isPublished: true,
          viewCount: 0,
          helpfulYes: 0,
          helpfulNo: 0,
          createdAt: now,
          updatedAt: now,
        });
        result.created.push(article.slug);
        continue;
      }

      const isCurrent =
        existing.title === article.title &&
        existing.summary === article.summary &&
        existing.content === article.content &&
        JSON.stringify((existing.steps ?? []).map((s) => [s.title, s.description])) ===
          JSON.stringify((article.steps ?? []).map((s) => [s.title, s.description]));
      if (isCurrent) {
        result.unchanged.push(article.slug);
        continue;
      }
      // Views and votes don't touch updatedAt; only an edit does.
      if (existing.updatedAt !== existing.createdAt && !force) {
        result.skipped.push(`${article.slug} (edited by an admin)`);
        continue;
      }
      await ctx.db.patch(existing._id, {
        title: article.title,
        summary: article.summary,
        content: article.content,
        steps: article.steps,
        searchTags: article.searchTags,
        order: article.order,
        updatedAt: now,
      });
      result.updated.push(article.slug);
    }
    return result;
  },
});

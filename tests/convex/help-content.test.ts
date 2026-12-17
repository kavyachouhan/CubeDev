import { describe, expect, it } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import {
  ALGORITHM_TRAINER_ARTICLES,
  FEATURE_TOURS_ARTICLE,
} from "../../convex/helpContent/algorithmTrainer";
import { asAdmin, makeConvex, seedUser } from "../setup/convex";
import { adminProfile } from "../fixtures/users";

describe("trainer help articles", () => {
  it("are complete and describe the trainer as it is now", () => {
    const slugs = ALGORITHM_TRAINER_ARTICLES.map((a) => a.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(ALGORITHM_TRAINER_ARTICLES.map((a) => a.order)).toEqual(slugs.map((_, i) => i));
    for (const article of ALGORITHM_TRAINER_ARTICLES) {
      expect(article.title && article.summary && article.content && article.searchTags.length).toBeTruthy();
      expect(article.steps?.map((s) => s.stepNumber) ?? []).toEqual(
        article.steps?.map((_, i) => i + 1) ?? [],
      );
      expect(JSON.stringify(article)).not.toMatch(
        /recognition drill|execution drill|blind|infinite|pattern memory|start training|guimond/i,
      );
    }
  });
});

describe("updateTrainerArticles", () => {
  const update = internal.helpMigrations.updateTrainerArticles;
  const total = ALGORITHM_TRAINER_ARTICLES.length + 1;

  async function setup() {
    const t = makeConvex();
    const insertArticle = (
      slug: string,
      categorySlug: string,
      extra: { updatedAt?: number; viewCount?: number; helpfulYes?: number } = {},
    ) =>
      t.run(async (ctx) => {
        const category =
          (await ctx.db
            .query("faqCategories")
            .withIndex("by_slug", (q) => q.eq("slug", categorySlug))
            .first())?._id ??
          (await ctx.db.insert("faqCategories", {
            name: categorySlug,
            slug: categorySlug,
            description: "",
            icon: "Zap",
            order: 0,
            isPublished: true,
            createdAt: 1,
            updatedAt: 1,
          }));
        return await ctx.db.insert("faqArticles", {
          categoryId: category,
          title: "Old",
          slug,
          summary: "Old",
          content: "Old",
          order: 0,
          isPublished: true,
          viewCount: 0,
          helpfulYes: 0,
          helpfulNo: 0,
          createdAt: 1,
          updatedAt: 1,
          ...extra,
        });
      });
    return { t, insertArticle };
  }

  it("updates old articles, adds new ones, keeps votes, and can be repeated", async () => {
    const { t, insertArticle } = await setup();
    const id = await insertArticle("spaced-repetition", "algorithm-trainer", {
      viewCount: 40,
      helpfulYes: 7,
    });
    await insertArticle(FEATURE_TOURS_ARTICLE.slug, "getting-started");

    const first = await t.mutation(update, {});
    expect(first.updated).toHaveLength(2);
    expect(first.created).toHaveLength(total - 2);
    const article = await t.run((ctx) => ctx.db.get(id));
    expect(article).toMatchObject({
      title: "How does spaced repetition work?",
      viewCount: 40,
      helpfulYes: 7,
    });

    const second = await t.mutation(update, {});
    expect(second.unchanged).toHaveLength(total);
    expect(await t.query(api.faq.getArticleBySlug, { slug: "custom-algorithm-sets" })).not.toBeNull();
  });

  it("leaves articles an admin has edited unless forced", async () => {
    const { t, insertArticle } = await setup();
    const id = await insertArticle("spaced-repetition", "algorithm-trainer");
    await insertArticle(FEATURE_TOURS_ARTICLE.slug, "getting-started");
    const adminId = await seedUser(t, adminProfile);
    await asAdmin(t, adminId).mutation(api.faq.updateArticle, { id, content: "My own words" });

    const result = await t.mutation(update, {});
    expect(result.skipped).toEqual(["spaced-repetition (edited by an admin)"]);
    expect((await t.run((ctx) => ctx.db.get(id)))?.content).toBe("My own words");

    expect((await t.mutation(update, { force: true })).updated).toEqual(["spaced-repetition"]);
    expect((await t.run((ctx) => ctx.db.get(id)))?.content).not.toBe("My own words");
  });

  it("reports a missing category instead of failing", async () => {
    const { t } = await setup();
    expect((await t.mutation(update, {})).skipped).toHaveLength(total);
  });
});

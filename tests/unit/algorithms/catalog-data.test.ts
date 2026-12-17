import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseCatalogFile } from "@/lib/algorithms/catalog-file";
import { checkCatalog } from "@/lib/algorithms/catalog-health";

/*
 * The reviewed catalogue files in data/catalog are imported through the admin
 * console. Every algorithm in them must solve the case it is filed under.
 */

const DIR = path.resolve(__dirname, "../../../data/catalog");
const files = readdirSync(DIR).filter((name) => name.endsWith(".json"));

describe.each(files)("data/catalog/%s", (name) => {
  const file = parseCatalogFile(readFileSync(path.join(DIR, name), "utf8"));

  it("has every algorithm on its own case, with one recommended per case", async () => {
    const slugs = [...new Set(file.cases.map((item) => item.setSlug ?? ""))];
    const issues = await checkCatalog({
      sets: slugs.map((slug) => ({
        slug,
        name: slug.toUpperCase(),
        caseCount: file.cases.filter((item) => item.setSlug === slug).length,
      })),
      cases: file.cases.map((item) => ({
        id: item.slug ?? item.caseName,
        setSlug: item.setSlug ?? "",
        slug: item.slug ?? item.caseName,
        caseName: item.caseName,
        recognition: item.recognition ?? [],
      })),
      algorithms: file.algorithms.map((algorithm) => ({
        setSlug: algorithm.setSlug ?? "",
        caseSlug: algorithm.caseSlug ?? "",
        notation: algorithm.notation,
        isDefault: algorithm.isDefault ?? false,
      })),
    });
    expect(issues.map((issue) => `${issue.caseName}: ${issue.message}`)).toEqual([]);
  });

  it("gives probabilities that add up to at most 1", () => {
    const total = file.cases.reduce((sum, item) => sum + (item.probability ?? 0), 0);
    expect(total).toBeLessThanOrEqual(1);
  });
});

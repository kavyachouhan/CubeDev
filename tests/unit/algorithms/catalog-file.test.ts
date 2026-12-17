import { describe, expect, it } from "vitest";
import { catalogBatches, parseCatalogFile } from "@/lib/algorithms/catalog-file";

describe("parseCatalogFile", () => {
  it("links records in older exports, which used database ids", () => {
    const file = parseCatalogFile(
      JSON.stringify({
        sets: [{ id: "s1", name: "PLL", slug: "pll", category: "CFOP", caseCount: 1, createdAt: 1 }],
        cases: [{ id: "c1", setId: "s1", caseName: "T Perm", slug: "t-perm", setupMoves: "R", createdAt: 1 }],
        algorithms: [
          { id: "a1", caseId: "c1", notation: "R U", isDefault: true, createdAt: 1 },
          { id: "a2", caseId: "deleted", notation: "L U" },
        ],
      }),
    );
    expect(file.cases[0]).toMatchObject({ setSlug: "pll", slug: "t-perm" });
    expect(file.algorithms).toHaveLength(1);
    expect(file.algorithms[0]).toMatchObject({ setSlug: "pll", caseSlug: "t-perm", isDefault: true });
    expect(JSON.stringify(file)).not.toMatch(/createdAt|caseCount|"id"/);
  });

  it("keeps a probability only when it is one", () => {
    const cases = [0.25, 0, 1.5, "1/4"].map((probability) => ({
      setSlug: "oll",
      caseName: `OLL ${String(probability)}`,
      setupMoves: "R",
      probability,
    }));
    const parsed = parseCatalogFile(JSON.stringify({ cases })).cases;
    expect(parsed.map((item) => item.probability)).toEqual([0.25, undefined, undefined, undefined]);
  });

  it("accepts sets on their own", () => {
    expect(parseCatalogFile('{"name":"A","category":"CFOP"}').sets).toHaveLength(1);
    expect(parseCatalogFile('[{"name":"A","category":"CFOP"}]').sets).toHaveLength(1);
  });

  it.each([
    ["nope", /valid JSON/],
    ["{}", /No sets, cases or algorithms/],
    ['{"sets":[{"name":"A"}]}', /Set 1 needs/],
    ['{"cases":[{"caseName":"A"}]}', /Case 1 needs/],
    ['{"algorithms":[{"caseName":"A"}]}', /Algorithm 1 has no notation/],
  ])("explains what's wrong with %s", (text, message) => {
    expect(() => parseCatalogFile(text)).toThrow(message);
  });
});

it("sends parents before children in limited batches", () => {
  const item = { name: "A", category: "C" };
  const batches = catalogBatches(
    {
      sets: [item],
      cases: Array.from({ length: 5 }, () => ({ caseName: "c", setupMoves: "R" })),
      algorithms: [{ notation: "R" }],
    },
    2,
  );
  expect(batches.map((b) => [b.sets.length, b.cases.length, b.algorithms.length])).toEqual([
    [1, 0, 0],
    [0, 2, 0],
    [0, 2, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]);
});

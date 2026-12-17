import { describe, expect, it } from "vitest";
import { checkCatalog, type HealthCatalog } from "@/lib/algorithms/catalog-health";

const T = "R U R' U' R' F R2 U' R' U' R U R' F'";
const T_ALTERNATIVE = "R U R' U' R' F R2 U' R' U' R U R' F' U";
const Y = "F R U' R' U' R U R' F' R U R' U' R' F R F'";
const SUNE = "R U R' U R U2 R'";

/** One set; each entry is a case name and its algorithms, recommended first. */
function catalog(slug: string, cases: Record<string, string[]>): HealthCatalog {
  const names = Object.keys(cases);
  return {
    sets: [{ slug, name: slug.toUpperCase(), caseCount: names.length }],
    cases: names.map((caseName) => ({
      id: caseName,
      setSlug: slug,
      slug: caseName,
      caseName,
      recognition: ["tip"],
    })),
    algorithms: names.flatMap((caseSlug) =>
      cases[caseSlug].map((notation, index) => ({
        setSlug: slug,
        caseSlug,
        notation,
        isDefault: index === 0,
      })),
    ),
  };
}

const messages = async (input: HealthCatalog) =>
  (await checkCatalog(input)).map((issue) => `${issue.caseName ?? issue.setName}: ${issue.message}`);

describe("checkCatalog", () => {
  it("passes correct algorithms, including ones that rotate the cube", async () => {
    expect(
      await messages(
        catalog("pll", {
          "T Perm": [T, T_ALTERNATIVE, `y ${T}`],
          "Y Perm": [Y],
          "Aa Perm": ["x R' U R' D2 R U' R' D2 R2", "x R' U R' D2 R U' R' D2 R2 x'"],
        }),
      ),
    ).toEqual([]);
    expect(await messages(catalog("oll", { "OLL 27": [SUNE], "OLL 45": ["F R U R' U' F'"] }))).toEqual([]);
  });

  it("finds algorithms that don't belong", async () => {
    expect(
      await messages(
        catalog("pll", {
          "Nb Perm": ["R' U R' F' U' F R U R' F R' F' R U' R"],
          "T Perm": [SUNE],
          "Y Perm": [Y, T],
          "Z Perm": ["spin it"],
        }),
      ),
    ).toEqual([
      "Nb Perm: Recommended algorithm breaks the first two layers",
      "T Perm: Recommended algorithm is for a case with twisted corners, which PLL doesn't have",
      `Y Perm: Alternative "${T}" solves a different case from the recommended one`,
      "Z Perm: Recommended algorithm isn't readable notation",
    ]);
  });

  it("finds cases filed twice, by moves or by what they solve", async () => {
    expect(
      await messages(
        catalog("oll", {
          "OLL 45": ["F R U R' U' F'"],
          "OLL 21": ["F R U R' U' F'"],
          "OLL 44": ["f R U R' U' f'"],
          "OLL 99": ["U f R U R' U' f' U2"],
        }),
      ),
    ).toEqual([
      "OLL 21: Has the same algorithm as OLL 45",
      "OLL 21: Recommended algorithm is for a case without a cross, but this is a Cross case",
      "OLL 99: Solves the same case as OLL 44",
    ]);
  });

  it("checks F2L algorithms for the front-right slot, whatever the rotation", async () => {
    expect(
      await messages(
        catalog("f2l", {
          "F2L 1": ["U R U' R'", "R' F R F'", "y' r' U' R U M'", "y U F' L F L2 U L"],
          "F2L 4": ["R U R'", "y2 L U L'"],
        }),
      ),
    ).toEqual([]);
    expect(
      await messages(
        catalog("f2l", {
          "F2L 1": ["U R U' R'", "R U R'", "R"],
          "F2L 4": ["U2 R U R'"],
          "F2L 5": ["U"],
        }),
      ),
    ).toEqual([
      `F2L 1: Alternative "R U R'" solves a different case from the recommended one`,
      `F2L 1: Alternative "R" breaks the cross or another slot`,
      "F2L 5: Recommended algorithm doesn't solve a pair",
    ]);
  });

  it("finds incomplete records in any set and puts errors first", async () => {
    const input = catalog("cll-2x2", { A: ["R U R'"], B: [], C: ["R U2 R'", "L U L'"] });
    input.sets[0].caseCount = 9;
    input.cases[0].recognition = [];
    input.algorithms[2].isDefault = true;
    expect(await messages(input)).toEqual([
      "B: Has no algorithm",
      "C: Has more than one recommended algorithm",
      "CLL-2X2: Says it has 9 cases, but 3 exist",
      "A: Has no recognition tips",
    ]);
  });
});

/**
 * Default grouping of the algorithm catalogue. Admins can override either
 * value per case; these defaults mean existing cases need no backfill.
 */

/** Sets (by slug) with a beginner-sized subset worth learning first. */
const STARTER_CASES: Record<string, ReadonlySet<string>> = {
  // Two-look PLL.
  pll: new Set(["t", "y", "ua", "ub", "h", "z"]),
  // Two-look OLL. The edge step uses the line (45) and the L shape (44);
  // the dot is one then the other. The corner step is the seven cross cases.
  oll: new Set(["44", "45", "21", "22", "23", "24", "25", "26", "27"]),
  // The four basic inserts.
  f2l: new Set(["1", "2", "3", "4"]),
};

export const STARTER_SET_SLUGS = Object.keys(STARTER_CASES);

const PLL_GROUPS: Record<string, string> = {
  ua: "Edges only",
  ub: "Edges only",
  h: "Edges only",
  z: "Edges only",
  aa: "Corners only",
  ab: "Corners only",
  e: "Corners only",
  t: "Adjacent corner swap",
  f: "Adjacent corner swap",
  ja: "Adjacent corner swap",
  jb: "Adjacent corner swap",
  ra: "Adjacent corner swap",
  rb: "Adjacent corner swap",
  ga: "G perms",
  gb: "G perms",
  gc: "G perms",
  gd: "G perms",
  v: "Diagonal corner swap",
  y: "Diagonal corner swap",
  na: "Diagonal corner swap",
  nb: "Diagonal corner swap",
};

const OLL_GROUPS: Array<[string, number[]]> = [
  ["Cross", [21, 22, 23, 24, 25, 26, 27]],
  ["T shapes", [33, 45]],
  ["Squares", [5, 6]],
  ["C shapes", [34, 46]],
  ["W shapes", [36, 38]],
  ["Corners oriented", [28, 57]],
  ["P shapes", [31, 32, 43, 44]],
  ["Small lightning bolts", [7, 8, 11, 12]],
  ["Big lightning bolts", [39, 40]],
  ["Fish shapes", [9, 10, 35, 37]],
  ["Knight moves", [13, 14, 15, 16]],
  ["Awkward shapes", [29, 30, 41, 42]],
  ["L shapes", [47, 48, 49, 50, 53, 54]],
  ["I shapes", [51, 52, 55, 56]],
  ["Dots", [1, 2, 3, 4, 17, 18, 19, 20]],
];

/** Corner-orientation prefixes shared by COLL, CLL, EG and ZBLL. */
const ORIENTATION_GROUPS: Record<string, string> = {
  s: "Sune",
  sune: "Sune",
  as: "Antisune",
  antisune: "Antisune",
  h: "H",
  pi: "Pi",
  u: "U",
  t: "T",
  l: "L",
  o: "Oriented",
};

export interface CatalogCase {
  caseName: string;
  group?: string;
  isStarter?: boolean;
}

/** "T Perm" → "t", "OLL 21" → "21", "EG1-AS3" → "as3". */
function caseToken(setSlug: string, caseName: string): string {
  const name = caseName.trim().toLowerCase();
  if (setSlug === "pll") return name.replace(/[\s-]*perm$/, "");
  if (setSlug === "oll" || setSlug === "f2l") return name.match(/\d+$/)?.[0] ?? name;
  return name.replace(/^eg-?\d-/, "");
}

export function caseGroup(setSlug: string | undefined, item: CatalogCase): string {
  if (item.group) return item.group;
  const slug = setSlug ?? "";
  const token = caseToken(slug, item.caseName);

  if (slug === "pll") return PLL_GROUPS[token] ?? "Other";
  if (slug === "oll") {
    const number = Number(token);
    return OLL_GROUPS.find(([, numbers]) => numbers.includes(number))?.[0] ?? "Other";
  }
  if (slug === "f2l") return isStarterCase(slug, item) ? "Basic inserts" : "All other cases";

  const prefix = slug === "zbll" ? token.split("-")[0] : token.replace(/\d+$/, "");
  return ORIENTATION_GROUPS[prefix] ?? "Other";
}

export function isStarterCase(setSlug: string | undefined, item: CatalogCase): boolean {
  if (item.isStarter !== undefined) return item.isStarter;
  const slug = setSlug ?? "";
  return STARTER_CASES[slug]?.has(caseToken(slug, item.caseName)) ?? false;
}

/** Trainer links carry the set because case slugs repeat between sets (COLL and CLL both have AS1). */
export function caseHref(caseSlug: string, setSlug: string | undefined): string {
  const base = `/cube-lab/algorithm-trainer/cases/${encodeURIComponent(caseSlug)}`;
  return setSlug ? `${base}?set=${encodeURIComponent(setSlug)}` : base;
}

export function slugify(name: string): string {
  return name.toLowerCase().replace(/\s+/g, "-");
}

/*
 * Reading admin catalogue files. Keeps only the fields the import accepts, and
 * converts older exports, which linked records by database id instead of slug.
 */

type Json = Record<string, unknown>;

export interface CatalogSet {
  name: string;
  slug?: string;
  category: string;
  description?: string;
  difficulty?: "beginner" | "intermediate" | "advanced";
  puzzleType?: string;
  order?: number;
  isPublished?: boolean;
}

export interface CatalogCase {
  setSlug?: string;
  setName?: string;
  caseName: string;
  slug?: string;
  setupMoves: string;
  recognition?: string[];
  difficulty?: number;
  frequency?: number;
  /** Exact chance a solve meets the case, 0 to 1. */
  probability?: number;
  order?: number;
  group?: string;
  isStarter?: boolean;
}

export interface CatalogAlgorithm {
  setSlug?: string;
  setName?: string;
  caseSlug?: string;
  caseName?: string;
  notation: string;
  moveCount?: number;
  fingerTricks?: string;
  notes?: string;
  videoUrl?: string;
  popularity?: number;
  isDefault?: boolean;
}

export interface CatalogFile {
  sets: CatalogSet[];
  cases: CatalogCase[];
  algorithms: CatalogAlgorithm[];
}

const DIFFICULTIES = ["beginner", "intermediate", "advanced"] as const;

const isRecord = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;
const number = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;
/** A probability: above 0 and at most 1. */
const fraction = (value: unknown) => {
  const n = number(value);
  return n !== undefined && n > 0 && n <= 1 ? n : undefined;
};
const flag = (value: unknown) => (typeof value === "boolean" ? value : undefined);
const list = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : []);

/** Throws an Error whose message can be shown to the admin. */
export function parseCatalogFile(input: string): CatalogFile {
  let data: unknown;
  try {
    data = JSON.parse(input);
  } catch {
    throw new Error("This isn't valid JSON.");
  }
  // A list of sets, or one set on its own, is also accepted.
  const root: Json = Array.isArray(data)
    ? { sets: data }
    : isRecord(data) && text(data.name) && text(data.category)
      ? { sets: [data] }
      : isRecord(data)
        ? data
        : {};

  const rawSets = list(root.sets);
  const rawCases = list(root.cases);
  const setById = new Map(rawSets.map((set) => [text(set.id), set]));
  const caseById = new Map(rawCases.map((item) => [text(item.id), item]));

  const sets = rawSets.map((set, index): CatalogSet => {
    const name = text(set.name);
    const category = text(set.category);
    if (!name || !category) throw new Error(`Set ${index + 1} needs a name and a category.`);
    return {
      name,
      slug: text(set.slug),
      category,
      description: text(set.description),
      difficulty: DIFFICULTIES.find((level) => level === set.difficulty),
      puzzleType: text(set.puzzleType),
      order: number(set.order),
      isPublished: flag(set.isPublished),
    };
  });

  const parentSet = (item: Json) => {
    const set = setById.get(text(item.setId));
    return {
      setSlug: text(item.setSlug) ?? text(set?.slug),
      setName: text(item.setName) ?? text(set?.name),
    };
  };

  const cases = rawCases.map((item, index): CatalogCase => {
    const caseName = text(item.caseName);
    const setupMoves = text(item.setupMoves);
    if (!caseName || !setupMoves) {
      throw new Error(`Case ${index + 1} needs a caseName and setupMoves.`);
    }
    return {
      ...parentSet(item),
      caseName,
      slug: text(item.slug),
      setupMoves,
      recognition: Array.isArray(item.recognition)
        ? item.recognition.flatMap((tip) => text(tip) ?? [])
        : undefined,
      difficulty: number(item.difficulty),
      frequency: number(item.frequency),
      probability: fraction(item.probability),
      order: number(item.order),
      group: text(item.group),
      isStarter: flag(item.isStarter),
    };
  });

  const algorithms = list(root.algorithms).flatMap((algorithm, index): CatalogAlgorithm[] => {
    const notation = text(algorithm.notation);
    if (!notation) throw new Error(`Algorithm ${index + 1} has no notation.`);
    const parent = caseById.get(text(algorithm.caseId));
    // Older exports include algorithms left behind by deleted cases.
    if (algorithm.caseId !== undefined && !parent && !text(algorithm.caseSlug)) return [];
    return [
      {
        ...parentSet(parent ?? algorithm),
        caseSlug: text(algorithm.caseSlug) ?? text(parent?.slug),
        caseName: text(algorithm.caseName) ?? text(parent?.caseName),
        notation,
        moveCount: number(algorithm.moveCount),
        fingerTricks: text(algorithm.fingerTricks),
        notes: text(algorithm.notes),
        videoUrl: text(algorithm.videoUrl),
        popularity: number(algorithm.popularity),
        isDefault: flag(algorithm.isDefault),
      },
    ];
  });

  if (sets.length + cases.length + algorithms.length === 0) {
    throw new Error("No sets, cases or algorithms found in this file.");
  }
  return { sets, cases, algorithms };
}

/** Splits a file into requests: parents before children, each within one transaction. */
export function catalogBatches(file: CatalogFile, size = 100): CatalogFile[] {
  const chunk = <T>(items: T[]) =>
    Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
      items.slice(i * size, (i + 1) * size),
    );
  return [
    ...chunk(file.sets).map((sets) => ({ sets, cases: [], algorithms: [] })),
    ...chunk(file.cases).map((cases) => ({ sets: [], cases, algorithms: [] })),
    ...chunk(file.algorithms).map((algorithms) => ({ sets: [], cases: [], algorithms })),
  ];
}

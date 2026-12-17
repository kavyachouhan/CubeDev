import { caseGroup } from "./catalog";
import { normalizeNotation } from "./import-set";

/*
 * Finds mistakes in the algorithm catalogue. Last-layer algorithms are run on a
 * real cube model, which catches what reading the notation can't: an algorithm
 * that scrambles the first two layers, or one filed under the wrong case.
 */

export interface HealthCatalog {
  sets: Array<{ slug: string; name: string; puzzleType?: string; caseCount: number }>;
  cases: Array<{
    id: string;
    setSlug: string;
    slug: string;
    caseName: string;
    recognition: string[];
    group?: string;
    isStarter?: boolean;
  }>;
  algorithms: Array<{ setSlug: string; caseSlug: string; notation: string; isDefault: boolean }>;
}

export interface HealthIssue {
  /** "error" teaches learners something wrong; "warning" is worth a look. */
  severity: "error" | "warning";
  setSlug: string;
  setName: string;
  /** Absent for problems with the set itself. */
  caseId?: string;
  caseName?: string;
  message: string;
}

/** What has to be true of a set's algorithms, for sets that solve the 3x3 last layer. */
const LAST_LAYER_SETS: Record<
  string,
  { edges: "oriented" | "any"; corners: "oriented" | "any"; compare: "orientation" | "corners" | "full" }
> = {
  oll: { edges: "any", corners: "any", compare: "orientation" },
  pll: { edges: "oriented", corners: "oriented", compare: "full" },
  coll: { edges: "oriented", corners: "any", compare: "corners" },
  zbll: { edges: "oriented", corners: "any", compare: "full" },
};

/** F2L algorithms are checked for the front-right slot, the angle the catalogue is written from. */
const F2L_SET = "f2l";

interface LastLayerState {
  keepsFirstTwoLayers: boolean;
  /** For F2L: the cross and the other three slots, and where the front-right pair starts. */
  pair: { keepsRest: boolean; identity: string };
  edgesOriented: boolean;
  cornersOriented: boolean;
  /** Same for two algorithms that solve the same case, whatever the angle. */
  identity: Record<"orientation" | "corners" | "full", string>;
}

type Analyse = (moves: string) => LastLayerState;

const LAST_LAYER = [0, 1, 2, 3];
const FIRST_TWO_LAYER_EDGES = [4, 5, 6, 7, 8, 9, 10, 11];
const FIRST_LAYER_CORNERS = [4, 5, 6, 7];
/** The front-right pair: the DFR corner and the FR edge. */
const PAIR_CORNER = 4;
const PAIR_EDGE = 8;

async function loadAnalyser(): Promise<Analyse> {
  const [{ cube3x3x3 }, { Alg }] = await Promise.all([
    import("cubing/puzzles"),
    import("cubing/alg"),
  ]);
  const puzzle = await cube3x3x3.kpuzzle();
  const solved = puzzle.defaultPattern();
  const centres = (pattern: typeof solved) => pattern.patternData.CENTERS.pieces.join();
  const home = centres(solved);
  const turns = ["", "U", "U2", "U'"].map((turn) => puzzle.algToTransformation(turn));
  // Solved cubes held every way round. An algorithm may finish with the cube
  // rotated, so the case is read from whichever start leaves the centres home.
  const starts = ["", "x", "x2", "x'", "z", "z'"].flatMap((tilt) =>
    ["", "y", "y2", "y'"].map((spin) => puzzle.algToTransformation(`${tilt} ${spin}`.trim())),
  );

  return (moves) => {
    const undo = puzzle.algToTransformation(new Alg(moves).invert());
    const effect = starts
      .map((start) => start.applyTransformation(undo))
      .find((candidate) => centres(candidate.toKPattern()) === home);
    if (!effect) throw new Error("No start leaves the centres home");
    const state = effect.toKPattern();
    const { EDGES, CORNERS } = state.patternData;
    const inPlace = (orbit: typeof EDGES, index: number) =>
      orbit.pieces[index] === index && orbit.orientation[index] === 0;
    const keepsFirstTwoLayers =
      FIRST_TWO_LAYER_EDGES.every((i) => inPlace(EDGES, i)) &&
      FIRST_LAYER_CORNERS.every((i) => inPlace(CORNERS, i));
    const keepsRest =
      FIRST_TWO_LAYER_EDGES.every((i) => i === PAIR_EDGE || inPlace(EDGES, i)) &&
      FIRST_LAYER_CORNERS.every((i) => i === PAIR_CORNER || inPlace(CORNERS, i));
    // The same F2L case with the top layer turned is the same case.
    const pairVariants = turns.map((turn) => {
      const seen = state.applyTransformation(turn).patternData;
      const corner = seen.CORNERS.pieces.indexOf(PAIR_CORNER);
      const edge = seen.EDGES.pieces.indexOf(PAIR_EDGE);
      return `${corner}${seen.CORNERS.orientation[corner]}|${edge}${seen.EDGES.orientation[edge]}`;
    });

    const variants = { orientation: [] as string[], corners: [] as string[], full: [] as string[] };
    if (keepsFirstTwoLayers) {
      // The same case seen from another side, or needing a final U turn.
      for (const before of turns) {
        for (const after of turns) {
          const seen = before
            .applyTransformation(effect)
            .applyTransformation(after)
            .toKPattern();
          const { EDGES: edges, CORNERS: corners } = seen.patternData;
          const orientation = LAST_LAYER.map(
            (i) => `${edges.orientation[i]}${corners.orientation[i]}`,
          ).join("");
          const cornerState = LAST_LAYER.map(
            (i) => `${corners.pieces[i]}${corners.orientation[i]}`,
          ).join("");
          variants.orientation.push(orientation);
          variants.corners.push(cornerState);
          variants.full.push(
            `${cornerState}|${LAST_LAYER.map((i) => `${edges.pieces[i]}${edges.orientation[i]}`).join("")}`,
          );
        }
      }
    }
    const smallest = (values: string[]) => [...values].sort()[0] ?? "";
    return {
      keepsFirstTwoLayers,
      pair: { keepsRest, identity: keepsRest ? [...pairVariants].sort()[0] : "" },
      edgesOriented: LAST_LAYER.every((i) => EDGES.orientation[i] === 0),
      cornersOriented: LAST_LAYER.every((i) => CORNERS.orientation[i] === 0),
      identity: {
        orientation: smallest(variants.orientation),
        corners: smallest(variants.corners),
        full: smallest(variants.full),
      },
    };
  };
}

/** Long enough to keep the page responsive without slowing the check. */
const YIELD_EVERY = 25;
const pause = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Checks the whole catalogue. `onProgress` receives 0 to 1. */
export async function checkCatalog(
  catalog: HealthCatalog,
  onProgress?: (done: number) => void,
): Promise<HealthIssue[]> {
  const analyse = await loadAnalyser();
  const issues: HealthIssue[] = [];
  const algorithmsByCase = new Map<string, HealthCatalog["algorithms"]>();
  for (const algorithm of catalog.algorithms) {
    const key = `${algorithm.setSlug}/${algorithm.caseSlug}`;
    algorithmsByCase.set(key, [...(algorithmsByCase.get(key) ?? []), algorithm]);
  }

  let checked = 0;
  for (const set of catalog.sets) {
    const cases = catalog.cases.filter((item) => item.setSlug === set.slug);
    const rules = LAST_LAYER_SETS[set.slug];
    const sameMoves = new Map<string, string>();
    const sameCase = new Map<string, string>();
    const base = { setSlug: set.slug, setName: set.name };

    if (cases.length !== set.caseCount) {
      issues.push({
        ...base,
        severity: "warning",
        message: `Says it has ${set.caseCount} cases, but ${cases.length} exist`,
      });
    }

    for (const item of cases) {
      const report = (severity: HealthIssue["severity"], message: string) =>
        issues.push({ ...base, severity, caseId: item.id, caseName: item.caseName, message });
      const algorithms = algorithmsByCase.get(`${set.slug}/${item.slug}`) ?? [];
      const recommended = algorithms.filter((algorithm) => algorithm.isDefault);

      if (algorithms.length === 0) report("error", "Has no algorithm");
      else if (recommended.length === 0) report("error", "Has no recommended algorithm");
      else if (recommended.length > 1) report("error", "Has more than one recommended algorithm");
      if (item.recognition.length === 0) report("warning", "Has no recognition tips");

      let expected: string | null = null;
      // Recommended first: alternatives are compared with it.
      for (const algorithm of [...recommended, ...algorithms.filter((a) => !a.isDefault)]) {
        const isMain = algorithm === recommended[0];
        const label = isMain ? "Recommended algorithm" : `Alternative "${algorithm.notation}"`;
        const moves = normalizeNotation(algorithm.notation);
        if (!moves) {
          report("error", `${label} isn't readable notation`);
          continue;
        }
        if (isMain) {
          const twin = sameMoves.get(moves);
          if (twin) report("error", `Has the same algorithm as ${twin}`);
          else sameMoves.set(moves, item.caseName);
        }
        let identity: string;
        if (set.slug === F2L_SET) {
          const pair = analyse(moves);
          if (!pair.pair.keepsRest) {
            report("error", `${label} breaks the cross or another slot`);
            continue;
          }
          if (pair.keepsFirstTwoLayers) {
            report("error", `${label} doesn't solve a pair`);
            continue;
          }
          identity = pair.pair.identity;
        } else {
          if (!rules) continue;
          const state = analyse(moves);
          if (!state.keepsFirstTwoLayers) {
            report("error", `${label} breaks the first two layers`);
            continue;
          }
          const needsEdges = rules.edges === "oriented" || caseGroup(set.slug, item) === "Cross";
          if (needsEdges && set.slug !== "oll" && !state.edgesOriented) {
            report("error", `${label} is for a case with flipped edges, which ${set.name} doesn't have`);
            continue;
          }
          if (needsEdges && !state.edgesOriented) {
            report("error", `${label} is for a case without a cross, but this is a Cross case`);
            continue;
          }
          if (rules.corners === "oriented" && !state.cornersOriented) {
            report("error", `${label} is for a case with twisted corners, which ${set.name} doesn't have`);
            continue;
          }
          if (set.slug === "oll" && state.edgesOriented && state.cornersOriented) {
            report("error", `${label} doesn't change orientation`);
            continue;
          }

          identity = state.identity[rules.compare];
        }
        if (isMain) {
          expected = identity;
          const twin = sameCase.get(identity);
          // Identical moves were already reported above.
          if (twin && sameMoves.get(moves) === item.caseName) {
            report("error", `Solves the same case as ${twin}`);
          } else if (!twin) sameCase.set(identity, item.caseName);
        } else if (expected !== null && identity !== expected) {
          report("error", `${label} solves a different case from the recommended one`);
        }
      }

      checked++;
      if (checked % YIELD_EVERY === 0) {
        onProgress?.(checked / Math.max(1, catalog.cases.length));
        await pause();
      }
    }
  }
  onProgress?.(1);
  return issues.sort(
    (a, b) => Number(a.severity === "warning") - Number(b.severity === "warning"),
  );
}

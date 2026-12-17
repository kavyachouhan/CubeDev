import { describe, expect, it } from "vitest";
import { serializeSet, TEMPLATE_CSV, type ExportableSet } from "@/lib/algorithms/export-set";
import { matchLibrary, normalizeNotation, parseSetFile } from "@/lib/algorithms/import-set";

const T = "R U R' U' R' F R2 U' R' U' R U R' F'";
const SUNE = "R U R' U R U2 R'";
const both = [
  { name: "T Perm", notation: T },
  { name: "Sune", notation: SUNE },
];

describe("normalizeNotation", () => {
  it.each([
    ["(R U R' U')2", "R U R' U' R U R' U'"],
    ["[R, U]", "R U R' U'"],
    ["(R U) (R’ U’)", "R U R' U'"],
    ["R U R'U' // trigger", "R U R' U'"],
    ["x' R U' R' 3Rw2", "x' R U' R' 3Rw2"],
  ])("reads %s", (raw, moves) => expect(normalizeNotation(raw)).toBe(moves));

  it.each(["hello world", "", "T Perm", "(R U)999999", "R U ("])("rejects %s", (raw) =>
    expect(normalizeNotation(raw)).toBeNull(),
  );
});

describe("parseSetFile formats", () => {
  const cases: Array<[string, string, string]> = [
    ["list of objects", "JSON", JSON.stringify([{ name: "T Perm", alg: T }, { case: "Sune", moves: SUNE }])],
    ["wrapped list", "JSON", JSON.stringify({ name: "X", algs: [{ name: "T Perm", Algorithm: T }, { name: "Sune", algs: [SUNE, "L U L'"] }] })],
    ["name to moves", "JSON", JSON.stringify({ "T Perm": T, Sune: [SUNE, "y2 L U L'"] })],
    ["grouped", "JSON", JSON.stringify({ PLL: { "T Perm": T }, OLL: { Sune: { alg: SUNE } } })],
    ["CSV with header", "CSV", `Case,Algorithm\nT Perm,"${T}"\nSune,${SUNE}`],
    ["CSV, columns reversed", "CSV", `notation,name\n${T},T Perm\n${SUNE},Sune`],
    ["CSV without header", "CSV", `T Perm,${T}\nSune,${SUNE}`],
    ["semicolons", "Semicolon-separated table", `name;alg\r\nT Perm;${T}\r\nSune;${SUNE}`],
    ["tabs", "Tab-separated table", `T Perm\t${T}\nSune\t${SUNE}`],
    ["colon list", "Text list", `# my algs\n\nT Perm: ${T}\nSune: ${SUNE}`],
    ["dash and numbering", "Text list", `1. T Perm - ${T}\n2) Sune - ${SUNE}`],
    ["no separator", "Text list", `T Perm ${T}\nSune ${SUNE}`],
  ];
  it.each(cases)("reads a %s", (_label, format, text) => {
    const result = parseSetFile(text);
    expect(result.algorithms).toEqual(both);
    expect(result.format).toBe(format);
    expect(result.skipped).toEqual([]);
  });

  it("names bare moves, including ones that start like JSON", () => {
    expect(parseSetFile(`${T}\n[R, U]`).algorithms).toEqual([
      { name: "Algorithm 1", notation: T },
      { name: "Algorithm 2", notation: "R U R' U'" },
    ]);
  });

  it("keeps notes and reads the template", () => {
    const { algorithms } = parseSetFile(TEMPLATE_CSV);
    expect(algorithms[0]).toEqual({ name: "T Perm", notation: T, notes: "Headlights on the left" });
    expect(algorithms[1].notation.split(" ")).toHaveLength(12);
  });

  it("imports good rows and explains the rest", () => {
    const result = parseSetFile(`name,alg\nT Perm,${T}\nBroken,do a flip\nEmpty,\nT Perm,${T}`);
    expect(result.algorithms).toHaveLength(1);
    expect(result.skipped).toEqual([
      { where: "Line 3", reason: 'Not cube notation: "do a flip"' },
      { where: "Line 4", reason: "No moves" },
      { where: "Line 5", reason: "Same as an earlier row" },
    ]);
  });

  it("stops at the size a set can hold", () => {
    const lines = Array.from({ length: 605 }, (_, i) => `Case ${i}: R U R'`).join("\n");
    const result = parseSetFile(lines);
    expect(result.algorithms).toHaveLength(600);
    expect(result.skipped).toHaveLength(5);
  });

  it.each([
    ['{"session1":[[[0,9000],"R U"]]}', /Data Management/],
    ['{"sessions":[],"solves":[]}', /Data Management/],
    ["Time,Scramble,Date\n9.1,R U R',2026", /Data Management/],
    ['{"name":"A",', /mistake/],
    ['["R U"', /mistake/],
    ["just some prose here", /No algorithms found\. Line 1/],
    ["   ", /nothing to import/],
    ["{}", /No algorithms found/],
  ])("explains why %s can't be imported", (text, message) => {
    expect(() => parseSetFile(text)).toThrow(message);
  });
});

describe("CubeDev files", () => {
  const set: ExportableSet = {
    name: "Mine",
    description: "Two looks",
    algorithms: [
      { name: "T Perm", notation: T, notes: null, setName: "PLL", caseId: "case1" },
      { name: "=Odd, name", notation: "my own words", notes: "a\nb", setName: "Mine", caseId: null },
    ],
  };

  it("round-trips JSON, keeping case links and personal notation", () => {
    const result = parseSetFile(serializeSet(set, "json"));
    expect(result).toMatchObject({ format: "CubeDev set", name: "Mine", description: "Two looks", skipped: [] });
    expect(result.algorithms).toEqual([
      { name: "T Perm", notation: T, caseId: "case1" },
      { name: "=Odd, name", notation: "my own words", notes: "a\nb" },
    ]);
  });

  it("round-trips CSV", () => {
    const drawable = { ...set, algorithms: [{ ...set.algorithms[1], notation: SUNE }] };
    expect(parseSetFile(serializeSet(drawable, "csv")).algorithms).toEqual([
      { name: "=Odd, name", notation: SUNE, notes: "a b" },
    ]);
  });

  it("still reads the first export format", () => {
    const result = parseSetFile(
      JSON.stringify({
        name: "Old",
        caseIds: ["a", 3, "a", "b"],
        customAlgorithms: [{ id: "x", name: "Alg", notation: "R U", notes: "", createdAt: 1 }],
        version: "1.0",
      }),
    );
    expect(result.caseIds).toEqual(["a", "b"]);
    expect(result.algorithms).toEqual([{ name: "Alg", notation: "R U" }]);
  });
});

describe("matchLibrary", () => {
  const library = [
    { _id: "t", caseName: "T Perm", defaultAlgorithm: T },
    { _id: "o21", caseName: "OLL 21", defaultAlgorithm: "F R U R' U' F'" },
    { _id: "o45", caseName: "OLL 45", defaultAlgorithm: "F R U R' U' F'" },
  ];

  it("links identical algorithms whatever they're called", () => {
    const result = matchLibrary({ caseIds: [], algorithms: [{ name: "My T", notation: T }] }, library);
    expect(result).toEqual({ caseIds: ["t"], custom: [], missing: 0 });
  });

  it("uses the name when several cases share an algorithm, and never guesses", () => {
    const shared = { notation: "F R U R' U' F'" };
    const result = matchLibrary(
      { caseIds: [], algorithms: [{ name: "oll-45", ...shared }, { name: "Easy one", ...shared }] },
      library,
    );
    expect(result.caseIds).toEqual(["o45"]);
    expect(result.custom).toEqual([{ name: "Easy one", ...shared }]);
  });

  it("prefers the case id, and counts cases that no longer exist", () => {
    const result = matchLibrary(
      { caseIds: ["t", "gone"], algorithms: [{ name: "x", notation: "L U L'", caseId: "o21" }] },
      library,
    );
    expect(result).toEqual({ caseIds: ["t", "o21"], custom: [], missing: 1 });
  });
});

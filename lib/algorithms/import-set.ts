import { Alg } from "cubing/alg";
import { parseDelimitedLine } from "@/lib/delimited";
import { analyzeNotation } from "@/lib/notation-utils";

/*
 * Reads algorithm sets from whatever people have: CubeDev's own export, JSON
 * from other tools, spreadsheets, or a list typed in a notes app. Rows that
 * can't be used are reported with a reason instead of failing the whole file.
 */

/** Marks a file written by the trainer. */
export const SET_FILE_FORMAT = "cubedev-algorithm-set";
export const MAX_SET_SIZE = 600;
const MAX_NAME = 100;
const MAX_TEXT = 500;
const MAX_JSON_DEPTH = 4;

export interface ImportedAlgorithm {
  name: string;
  notation: string;
  notes?: string;
  /** Library case id, when the file came from CubeDev. */
  caseId?: string;
}

export interface SkippedRow {
  /** Where it is in the file, e.g. "Line 4". */
  where: string;
  reason: string;
}

export interface ParsedSet {
  /** What the file was read as, e.g. "CSV". */
  format: string;
  name?: string;
  description?: string;
  algorithms: ImportedAlgorithm[];
  /** Library cases listed by id alone, as older CubeDev exports did. */
  caseIds: string[];
  skipped: SkippedRow[];
}

type Json = Record<string, unknown>;

const NAME_KEYS = ["name", "casename", "case", "title", "label"];
const NOTATION_KEYS = ["notation", "alg", "algorithm", "moves", "algs", "algorithms", "solution"];
const NOTES_KEYS = ["notes", "note", "comment", "comments", "fingertricks"];
const LIST_KEYS = ["algorithms", "algs", "cases", "items", "data"];

const isRecord = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const asText = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;
const fold = (key: string) => key.toLowerCase().replace(/[\s_-]/g, "");
const field = (record: Json, keys: string[]): unknown => {
  const found = Object.keys(record).find((key) => keys.includes(fold(key)));
  return found === undefined ? undefined : record[found];
};

const SOLVES_MESSAGE =
  "This file contains timer solves, not algorithms. Import solves from Settings, under Data Management.";

/**
 * Plain moves for an algorithm: typographic quotes fixed, comments dropped,
 * and brackets, repeats and commutators written out, so it can be drawn and
 * compared. Null when it isn't standard cube notation.
 */
export function normalizeNotation(raw: string): string | null {
  const text = raw
    .replace(/[‘’′`´]/g, "'")
    .replace(/\/\/.*$/gm, "")
    .replace(/'(?=[A-Za-z([])/g, "' ")
    .replace(/\s+/g, " ")
    .trim();
  // A three-digit repeat is a typo, and writing it out could freeze the page.
  if (!text || /[)\]]\d{3,}/.test(text)) return null;
  try {
    const moves = Alg.fromString(text).expand().toString();
    return moves && analyzeNotation(moves).isFullyValid ? moves : null;
  } catch {
    return null;
  }
}

class SetBuilder {
  readonly algorithms: ImportedAlgorithm[] = [];
  readonly skipped: SkippedRow[] = [];
  private readonly seen = new Set<string>();

  skip(where: string, reason: string) {
    this.skipped.push({ where, reason });
  }

  /** `keepNotation` is for CubeDev files, whose algorithms may use the user's own notation. */
  add(
    row: { name?: string; notation?: string; notes?: string; caseId?: string },
    where: string,
    keepNotation = false,
  ) {
    const raw = row.notation?.trim();
    if (!raw) return this.skip(where, "No moves");
    const notation = normalizeNotation(raw) ?? (keepNotation ? raw : null);
    if (!notation) {
      const shown = raw.length > 40 ? `${raw.slice(0, 40)}…` : raw;
      return this.skip(where, `Not cube notation: "${shown}"`);
    }
    if (notation.length > MAX_TEXT) return this.skip(where, "Too many moves");
    if (this.algorithms.length >= MAX_SET_SIZE) {
      return this.skip(where, `A set holds up to ${MAX_SET_SIZE} algorithms`);
    }
    const name = (row.name?.trim() || `Algorithm ${this.algorithms.length + 1}`).slice(0, MAX_NAME);
    const identity = `${row.name?.trim().toLowerCase() ?? ""}|${notation}`;
    if (this.seen.has(identity)) return this.skip(where, "Same as an earlier row");
    this.seen.add(identity);
    this.algorithms.push({
      name,
      notation,
      ...(row.notes?.trim() && { notes: row.notes.trim().slice(0, MAX_TEXT) }),
      ...(row.caseId && { caseId: row.caseId }),
    });
  }
}

function readCubeDevSet(data: Json, builder: SetBuilder): string[] {
  const custom = Array.isArray(data.customAlgorithms) ? data.customAlgorithms : [];
  const rows = Array.isArray(data.algorithms) ? data.algorithms : custom;
  rows.forEach((row: unknown, index) => {
    const where = `Algorithm ${index + 1}`;
    if (!isRecord(row)) return builder.skip(where, "Not an algorithm");
    builder.add(
      {
        name: asText(row.name),
        notation: asText(row.notation),
        notes: asText(row.notes),
        caseId: asText(row.caseId),
      },
      where,
      true,
    );
  });
  return Array.isArray(data.caseIds)
    ? [...new Set(data.caseIds.filter((id): id is string => typeof id === "string"))]
    : [];
}

/** First algorithm in a value that may hold several alternatives. */
function firstNotation(value: unknown): string | undefined {
  if (Array.isArray(value)) return firstNotation(value[0]);
  if (isRecord(value)) return firstNotation(field(value, NOTATION_KEYS));
  return asText(value);
}

/** Walks JSON of unknown shape, collecting anything that names an algorithm. */
function readJson(value: unknown, name: string | undefined, where: string, builder: SetBuilder, depth = 0) {
  if (depth > MAX_JSON_DEPTH) return builder.skip(where, "Nested too deeply");
  if (typeof value === "string") return builder.add({ name, notation: value }, where);
  if (Array.isArray(value)) {
    // A list under a case name holds alternatives; the first is the main one.
    if (name && value.every((item) => typeof item === "string")) {
      return builder.add({ name, notation: firstNotation(value) }, where);
    }
    value.forEach((item, index) =>
      readJson(item, undefined, name ? `${name}, item ${index + 1}` : `Item ${index + 1}`, builder, depth + 1),
    );
    return;
  }
  if (!isRecord(value)) return builder.skip(where, "Not an algorithm");

  const listKey = Object.keys(value).find(
    (key) =>
      LIST_KEYS.includes(fold(key)) &&
      ((Array.isArray(value[key]) && value[key].some(isRecord) && !field(value, ["case", "casename"])) ||
        (isRecord(value[key]) && fold(key) !== "algorithm")),
  );
  if (listKey !== undefined) return readJson(value[listKey], undefined, where, builder, depth + 1);

  const notation = firstNotation(field(value, NOTATION_KEYS));
  if (notation !== undefined) {
    return builder.add(
      {
        name: asText(field(value, NAME_KEYS)) ?? name,
        notation,
        notes: asText(field(value, NOTES_KEYS)),
      },
      where,
    );
  }
  const entries = Object.entries(value);
  if (entries.length === 0 || field(value, NAME_KEYS) !== undefined) {
    return builder.skip(where, "No moves");
  }
  for (const [key, entry] of entries) readJson(entry, key, key, builder, depth + 1);
}

interface Line {
  number: number;
  text: string;
}

const where = (line: Line) => `Line ${line.number}`;

function readTable(lines: Line[], delimiter: string): SetBuilder | null {
  const rows = lines.map((line) => ({
    line,
    cells: parseDelimitedLine(line.text, delimiter).map((cell) =>
      // Undoes the quote our CSV export adds so spreadsheets don't run a formula.
      cell.replace(/^'(?=[=+\-@])/, ""),
    ),
  }));
  const header = rows[0].cells.map(fold);
  const notationColumn = header.findIndex((cell) => NOTATION_KEYS.includes(cell));
  const builder = new SetBuilder();

  if (notationColumn >= 0) {
    const nameColumn = header.findIndex((cell) => NAME_KEYS.includes(cell));
    const notesColumn = header.findIndex((cell) => NOTES_KEYS.includes(cell));
    for (const { line, cells } of rows.slice(1)) {
      builder.add(
        { name: cells[nameColumn], notation: cells[notationColumn], notes: cells[notesColumn] },
        where(line),
      );
    }
    return builder;
  }
  if (header.includes("scramble") && header.includes("time")) throw new Error(SOLVES_MESSAGE);

  // Without a header, the moves are whichever cell reads as the longest algorithm.
  for (const { line, cells } of rows) {
    if (cells.length < 2) return null;
    let best = -1;
    let length = 0;
    cells.forEach((cell, index) => {
      const moves = normalizeNotation(cell)?.split(" ").length ?? 0;
      if (moves > length) {
        best = index;
        length = moves;
      }
    });
    const others = cells.filter((cell, index) => index !== best && cell);
    if (best < 0) builder.skip(where(line), "No moves found");
    else builder.add({ name: others[0], notation: cells[best], notes: others[1] }, where(line));
  }
  return builder.algorithms.length > 0 ? builder : null;
}

const SEPARATOR = /\s*[:=|]\s*|\s+[-–—]\s+/g;

/** "T Perm: R U R' …", "T Perm - R U …", "T Perm R U …" or only the moves. */
function splitLine(text: string): { name?: string; notation: string } | null {
  if (normalizeNotation(text)) return { notation: text };
  for (const match of text.matchAll(SEPARATOR)) {
    const name = text.slice(0, match.index);
    const notation = text.slice(match.index + match[0].length);
    if (name.trim() && normalizeNotation(notation)) return { name, notation };
  }
  const words = text.split(/\s+/);
  for (let index = 1; index <= words.length - 2; index++) {
    const notation = words.slice(index).join(" ");
    if (normalizeNotation(notation)) return { name: words.slice(0, index).join(" "), notation };
  }
  return null;
}

function readText(lines: Line[]): SetBuilder {
  const builder = new SetBuilder();
  for (const line of lines) {
    const row = splitLine(line.text.replace(/^(?:\d+[.)]|[-*•])\s+/, ""));
    if (row) builder.add(row, where(line));
    else builder.skip(where(line), "No moves found");
  }
  return builder;
}

function tryJson(text: string): { value: unknown } | null {
  if (!/^[{[]/.test(text)) return null;
  try {
    return { value: JSON.parse(text) };
  } catch {
    // "[R, U]" is a commutator, not broken JSON; a double quote settles it.
    if (text.startsWith("{") || text.includes('"')) {
      throw new Error("This looks like JSON, but it has a mistake in it. Check the brackets, quotes and commas.");
    }
    return null;
  }
}

/**
 * Reads a set from text in any supported format. Throws an Error whose message
 * can be shown to the user when there is nothing to import.
 */
export function parseSetFile(input: string): ParsedSet {
  const text = input.replace(/^﻿/, "").trim();
  const json = tryJson(text);
  let format: string;
  let builder = new SetBuilder();
  let caseIds: string[] = [];
  let name: string | undefined;
  let description: string | undefined;

  if (json) {
    const data = json.value;
    if (isRecord(data)) {
      if (Object.keys(data).some((key) => /^session\d+$/i.test(key)) || Array.isArray(data.solves)) {
        throw new Error(SOLVES_MESSAGE);
      }
      name = asText(data.name)?.slice(0, MAX_NAME);
      description = asText(data.description)?.slice(0, MAX_TEXT);
    }
    if (isRecord(data) && (data.format === SET_FILE_FORMAT || Array.isArray(data.caseIds))) {
      format = "CubeDev set";
      caseIds = readCubeDevSet(data, builder);
    } else {
      format = "JSON";
      readJson(data, undefined, "File", builder);
    }
  } else {
    const lines = text
      .split(/\r?\n/)
      .map((line, index) => ({ number: index + 1, text: line.trim() }))
      .filter((line) => line.text && !/^(#|\/\/)/.test(line.text));
    if (lines.length === 0) throw new Error("There's nothing to import yet.");

    let table: { format: string; builder: SetBuilder } | null = null;
    for (const [delimiter, label] of [
      ["\t", "Tab-separated table"],
      [";", "Semicolon-separated table"],
      [",", "CSV"],
    ] as const) {
      if (!lines[0].text.includes(delimiter)) continue;
      const result = readTable(lines, delimiter);
      if (result) {
        table = { format: label, builder: result };
        break;
      }
    }
    format = table?.format ?? "Text list";
    builder = table?.builder ?? readText(lines);
  }

  if (builder.algorithms.length === 0 && caseIds.length === 0) {
    const [first] = builder.skipped;
    throw new Error(
      first ? `No algorithms found. ${first.where}: ${first.reason}.` : "No algorithms found.",
    );
  }
  return {
    format,
    name,
    description,
    algorithms: builder.algorithms,
    caseIds,
    skipped: builder.skipped,
  };
}

export interface LibraryCase<Id extends string = string> {
  _id: Id;
  caseName: string;
  defaultAlgorithm: string;
}

/**
 * Splits an import into library cases and the user's own algorithms. Linking
 * to the case keeps its progress, where a copy would be scheduled twice.
 */
export function matchLibrary<Id extends string>(
  parsed: Pick<ParsedSet, "algorithms" | "caseIds">,
  library: LibraryCase<Id>[],
): { caseIds: Id[]; custom: ImportedAlgorithm[]; missing: number } {
  const byId = new Map<string, LibraryCase<Id>>(library.map((item) => [item._id, item]));
  const byNotation = new Map<string, LibraryCase<Id>[]>();
  for (const item of library) {
    const key = normalizeNotation(item.defaultAlgorithm) ?? item.defaultAlgorithm;
    byNotation.set(key, [...(byNotation.get(key) ?? []), item]);
  }
  const simplify = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

  const caseIds = new Set<Id>();
  const custom: ImportedAlgorithm[] = [];
  let missing = 0;
  for (const id of parsed.caseIds) {
    const item = byId.get(id);
    if (item) caseIds.add(item._id);
    else missing++;
  }
  for (const algorithm of parsed.algorithms) {
    const candidates = byNotation.get(algorithm.notation) ?? [];
    const match =
      (algorithm.caseId ? byId.get(algorithm.caseId) : undefined) ??
      // Some cases share an algorithm between sets; then only the name can decide.
      (candidates.length === 1
        ? candidates[0]
        : candidates.find((item) => simplify(item.caseName) === simplify(algorithm.name)));
    if (match) caseIds.add(match._id);
    else custom.push(algorithm);
  }
  return { caseIds: [...caseIds], custom, missing };
}

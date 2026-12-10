import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { csvFileName, escapeCsvCell, toCsv } from "@/lib/wca-tools/csv";
import { TOOLS, getTool } from "@/lib/wca-tools/registry";
import { compareEvent, countWins } from "@/lib/wca-tools/compare";
import {
  parseScopeKey,
  recordsForScope,
  scopeKeyFor,
  scopeLabel,
} from "@/lib/wca-tools/scope";
import type { RecordsTable, WcaPerson } from "@/lib/wca-tools/types";

describe("tool registry", () => {
  it("has unique slugs and short copy for every tool", () => {
    const slugs = TOOLS.map((t) => t.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const tool of TOOLS) {
      expect(tool.slug).toMatch(/^[a-z0-9-]+$/);
      // Hub cards and page headers stay short (CubeDev headers are one sentence).
      expect(tool.tagline.split(" ").length).toBeLessThanOrEqual(6);
      expect(tool.description.length).toBeLessThanOrEqual(90);
      expect(getTool(tool.slug)).toBe(tool);
    }
  });

  it("documents the methodology and sources of every tool", () => {
    for (const tool of TOOLS) {
      expect(tool.methodology.summary.length).toBeGreaterThan(20);
      expect(tool.methodology.steps.length).toBeGreaterThan(0);
      expect(tool.methodology.sources.length).toBeGreaterThan(0);
      expect(tool.dataSources.length).toBeGreaterThan(0);
      for (const source of tool.methodology.sources) {
        expect(source.url).toMatch(/^https:\/\//);
      }
    }
  });

  it("maps every tool to a component", () => {
    const source = readFileSync(
      path.resolve(__dirname, "../../../components/wca-tools/tool-components.tsx"),
      "utf8",
    );
    for (const tool of TOOLS) {
      expect(source, `${tool.slug} has no component`).toMatch(
        new RegExp(`(?:"${tool.slug}"|\\b${tool.slug}):\\s*dynamic\\(`),
      );
    }
  });
});

describe("csv", () => {
  it("quotes and escapes per RFC 4180", () => {
    expect(escapeCsvCell('He said "hi", then left')).toBe('"He said ""hi"", then left"');
    expect(escapeCsvCell("line\nbreak")).toBe('"line\nbreak"');
    expect(escapeCsvCell(null)).toBe("");
    expect(escapeCsvCell(42)).toBe("42");
    expect(escapeCsvCell(Infinity)).toBe("");
  });
  it("neutralizes spreadsheet formulas", () => {
    expect(escapeCsvCell("=HYPERLINK(\"x\")")).toBe('"\'=HYPERLINK(""x"")"');
    expect(escapeCsvCell("+1")).toBe("'+1");
    expect(escapeCsvCell("-1")).toBe("'-1");
    expect(escapeCsvCell("@SUM")).toBe("'@SUM");
  });
  it("keeps result times as text so Excel doesn't turn them into clock times", () => {
    expect(escapeCsvCell("1:29.24")).toBe('"=""1:29.24"""');
    expect(escapeCsvCell("10:00")).toBe('"=""10:00"""');
    expect(escapeCsvCell("1:02:03.45")).toBe('"=""1:02:03.45"""');
    // Plain seconds stay numbers; anything else time-like but not strictly a
    // time still goes through formula-injection protection.
    expect(escapeCsvCell("15.57")).toBe("15.57");
    expect(escapeCsvCell("1:29.24+HYPERLINK()")).toBe("1:29.24+HYPERLINK()");
    expect(escapeCsvCell("=1:29")).toBe("'=1:29");
  });
  it("builds a document with CRLF rows", () => {
    expect(toCsv(["a", "b"], [[1, "x"], [null, "y"]])).toBe("a,b\r\n1,x\r\n,y");
  });
  it("makes safe file names", () => {
    expect(csvFileName("kinch", "2009ZEMD01", "world")).toBe("kinch-2009ZEMD01-world.csv");
    expect(csvFileName("../../etc", "pass wd")).toBe("etc-pass-wd.csv");
  });
});

const person: WcaPerson = {
  wcaId: "2009ZEMD01",
  name: "Test",
  country: { id: "Cote d_Ivoire", name: "Côte d'Ivoire", iso2: "CI", continentId: "_Africa" },
  competitionCount: 1,
  personalRecords: {},
};

describe("scope", () => {
  it("builds dataset keys from a person's region", () => {
    expect(scopeKeyFor(person, "world")).toBe("world");
    expect(scopeKeyFor(person, "continent")).toBe("continent:africa");
    expect(scopeKeyFor(person, "country")).toBe("country:CI");
    expect(scopeKeyFor({ ...person, country: { ...person.country, continentId: "_Mars" } }, "continent")).toBeNull();
  });
  it("labels scopes", () => {
    expect(scopeLabel(person, "continent")).toBe("Africa");
    expect(scopeLabel(person, "country")).toBe("Côte d'Ivoire");
  });
  it("validates untrusted scope keys", () => {
    expect(parseScopeKey("world")).toEqual({ key: "world", datasetPath: "world" });
    expect(parseScopeKey("continent:north-america")?.datasetPath).toBe("north-america");
    expect(parseScopeKey("country:AU")?.datasetPath).toBe("AU");
    for (const bad of [null, "", "galaxy", "continent:atlantis", "country:usa", "country:../x", "country:AU:x", "continent:"]) {
      expect(parseScopeKey(bad), String(bad)).toBeNull();
    }
  });
  it("picks records by WCA continent and country id", () => {
    const records: RecordsTable = {
      world: { "333": { single: 1 } },
      continental: { _Africa: { "333": { single: 2 } } },
      national: { "Cote d_Ivoire": { "333": { single: 3 } } },
    };
    expect(recordsForScope(records, person, "world")["333"].single).toBe(1);
    expect(recordsForScope(records, person, "continent")["333"].single).toBe(2);
    expect(recordsForScope(records, person, "country")["333"].single).toBe(3);
    expect(recordsForScope({ ...records, national: {} }, person, "country")).toEqual({});
  });
});

describe("compare", () => {
  const pr = (single: number) => ({ "333": { single: { best: single, ranks: { world: 1, continent: 1, country: 1 } } } });

  it("finds the leader and shares ties", () => {
    expect(compareEvent("333", [pr(900), pr(800), undefined], "single")).toEqual({
      eventId: "333",
      values: [900, 800, null],
      leaders: [1],
    });
    expect(compareEvent("333", [pr(800), pr(800)], "single").leaders).toEqual([0, 1]);
    expect(compareEvent("444", [pr(800)], "single").leaders).toEqual([]);
  });
  it("counts outright wins only where two or more compete", () => {
    const comparisons = [
      compareEvent("333", [pr(900), pr(800)], "single"),
      compareEvent("333", [pr(800), pr(800)], "single"),
      compareEvent("333", [pr(800), undefined], "single"),
    ];
    expect(countWins(comparisons, 2)).toEqual([0, 1]);
  });
});

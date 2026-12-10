import { describe, expect, it } from "vitest";
import {
  averageOfN,
  compareMbld,
  computeFinalTime,
  computeRoundResult,
  effectivePenalty,
  formatMbldResult,
  formatResult,
  formatSolveResult,
  inspectionPenalty,
  isDnfSolve,
  markPenalty,
  mbldScore,
  mbldTimeLimitMs,
  meanOfN,
  officialResultMs,
  parseManualTime,
  resolveResult,
  secondsToCentisMs,
  type AttemptFacts,
} from "@/lib/cubing/penalty";

describe("inspectionPenalty (A3a1, A4d1, A4d2)", () => {
  it.each([
    [0, "none"],
    [14_990, "none"],
    [14_999, "none"],
    [15_000, "+2"],
    [16_990, "+2"],
    [16_999, "+2"],
    [17_000, "DNF"],
    [30_000, "DNF"],
  ])("%ims elapsed → %s", (elapsed, expected) => {
    expect(inspectionPenalty(elapsed)).toBe(expected);
  });
});

describe("resolveResult / computeFinalTime", () => {
  const raw = 12_340;

  it("keeps a clean solve at its raw time", () => {
    const r = resolveResult({ rawMs: raw, penalty: "none" });
    expect(r).toMatchObject({ finalMs: raw, plusTwoMs: 0, isDnf: false, penalty: "none" });
    expect(r.display).toBe("12.34");
  });

  it("adds a manual +2", () => {
    expect(computeFinalTime(raw, "+2")).toBe(14_340);
  });

  it("adds an inspection +2", () => {
    expect(computeFinalTime(raw, "none", "+2")).toBe(14_340);
  });

  it("sums inspection and manual +2 into +4 (A7b4)", () => {
    const r = resolveResult({ rawMs: raw, penalty: "+2", inspectionPenalty: "+2" });
    expect(r.finalMs).toBe(16_340);
    expect(r.plusTwoMs).toBe(4_000);
    expect(r.display).toBe("12.34 + 4 = 16.34");
  });

  it("lets DNF from either source dominate", () => {
    expect(computeFinalTime(raw, "DNF")).toBe(Infinity);
    expect(computeFinalTime(raw, "+2", "DNF")).toBe(Infinity);
    expect(computeFinalTime(raw, "DNF", "+2")).toBe(Infinity);
    expect(resolveResult({ rawMs: raw, penalty: "none", inspectionPenalty: "DNF" }).display).toBe("DNF");
  });

  it("treats a missing or null inspection penalty as none", () => {
    expect(computeFinalTime(raw, "none", undefined)).toBe(raw);
    expect(computeFinalTime(raw, "none", null)).toBe(raw);
  });

  it("derives the effective penalty from both sources", () => {
    expect(effectivePenalty({ penalty: "none", inspectionPenalty: "+2" })).toBe("+2");
    expect(effectivePenalty({ penalty: "+2", inspectionPenalty: "DNF" })).toBe("DNF");
    expect(isDnfSolve({ penalty: "none", inspectionPenalty: "DNF" })).toBe(true);
  });

  it("marks the list suffix for any +2", () => {
    expect(formatSolveResult({ penalty: "none", inspectionPenalty: "+2", finalTime: 14_340 })).toBe("14.34+");
    expect(formatSolveResult({ penalty: "DNF", finalTime: Infinity })).toBe("DNF");
  });
});

describe("markPenalty: one path for buttons, shortcuts and the edit modal", () => {
  const withInspection: AttemptFacts = { rawMs: 10_000, penalty: "none", inspectionPenalty: "+2" };

  it("+2 on top of an inspection +2 gives +4", () => {
    expect(resolveResult(markPenalty(withInspection, "+2")).finalMs).toBe(14_000);
  });

  it("DNF dominates", () => {
    expect(resolveResult(markPenalty(withInspection, "DNF")).isDnf).toBe(true);
  });

  it("OK clears both the manual and the inspection penalty", () => {
    const ok = markPenalty({ ...withInspection, penalty: "DNF" }, "OK");
    expect(ok).toMatchObject({ penalty: "none", inspectionPenalty: "none" });
    expect(resolveResult(ok).finalMs).toBe(10_000);
  });

  it("clear removes only the manual penalty, keeping inspection +2", () => {
    const cleared = markPenalty({ ...withInspection, penalty: "+2" }, "clear");
    expect(cleared).toMatchObject({ penalty: "none", inspectionPenalty: "+2" });
    expect(resolveResult(cleared).finalMs).toBe(12_000);
  });

  it("keeps other fields of the solve", () => {
    const solve = { ...withInspection, id: "abc", event: "333" };
    expect(markPenalty(solve, "+2")).toMatchObject({ id: "abc", event: "333" });
  });
});

describe("formatResult (9f1, 9f2)", () => {
  it.each([
    [0, "0.00"],
    [1_265, "1.26"], // truncated, not rounded
    [12_349, "12.34"],
    [59_999, "59.99"],
    [62_340, "1:02.34"],
    [599_999, "9:59.99"],
    [600_000, "10:00"], // 10 minutes or more: whole seconds
    [623_990, "10:23"],
    [3_600_000, "1:00:00"],
    [Infinity, "DNF"],
    [NaN, "DNF"],
  ])("%i → %s", (ms, text) => {
    expect(formatResult(ms)).toBe(text);
  });

  it("formats Multi-Blind times in whole seconds", () => {
    expect(formatResult(312_870, { eventId: "333mbf" })).toBe("5:12");
  });

  it("rounds averages instead of truncating", () => {
    expect(officialResultMs(12_345, { average: true })).toBe(12_350);
    expect(officialResultMs(12_345)).toBe(12_340);
    expect(officialResultMs(600_500, { average: true })).toBe(601_000);
    expect(officialResultMs(600_499, { average: true })).toBe(600_000);
  });
});

describe("averages (9f8-9f11)", () => {
  it("ao5 drops best and worst", () => {
    expect(averageOfN([10_000, 11_000, 12_000, 13_000, 20_000], 5)).toBe(12_000);
  });

  it("ao5 allows one DNF and is DNF with two", () => {
    expect(averageOfN([10_000, 11_000, 12_000, 13_000, Infinity], 5)).toBe(12_000);
    expect(averageOfN([10_000, 11_000, 12_000, Infinity, Infinity], 5)).toBe(Infinity);
  });

  it("ao12 trims one each side", () => {
    const times = Array.from({ length: 12 }, (_, i) => 10_000 + i * 1_000);
    expect(averageOfN(times, 12)).toBe(15_500);
  });

  it("ao100 allows five DNFs", () => {
    const times = [...Array(95).fill(10_000), ...Array(5).fill(Infinity)];
    expect(averageOfN(times, 100)).toBe(10_000);
    expect(averageOfN([...times.slice(1), Infinity], 100)).toBe(Infinity);
  });

  it("returns null with too few results", () => {
    expect(averageOfN([10_000], 5)).toBeNull();
  });

  it("mo3 is DNF with any DNF", () => {
    expect(meanOfN([10_000, 11_000, 12_000], 3)).toBe(11_000);
    expect(meanOfN([10_000, 11_000, Infinity], 3)).toBe(Infinity);
  });

  it("rounds the average to centiseconds", () => {
    // mean of 10.01, 10.02, 10.02 is 10.0166…: rounded, not truncated
    expect(averageOfN([10_000, 10_010, 10_020, 10_020, 20_000], 5)).toBe(10_020);
  });

  it("computes a round result per format", () => {
    const r = [12_000, Infinity, 11_000];
    expect(computeRoundResult(r, "bo3")).toBe(11_000);
    expect(computeRoundResult(r, "mo3")).toBe(Infinity);
    expect(computeRoundResult([Infinity], "bo1")).toBe(Infinity);
  });
});

describe("Multi-Blind (9f12c, H1b)", () => {
  it.each([
    [2, 2, 2, false],
    [1, 2, 0, true], // only one cube solved
    [2, 4, 0, false], // zero points but two solved: valid
    [3, 7, -1, true], // negative
    [4, 5, 3, false],
    [0, 2, -2, true],
  ])("%i/%i → %i points, DNF %s", (solved, attempted, points, isDnf) => {
    expect(mbldScore({ solved, attempted })).toEqual({ points, isDnf });
  });

  it("limits 10 minutes per cube up to 60 minutes", () => {
    expect(mbldTimeLimitMs(2)).toBe(1_200_000);
    expect(mbldTimeLimitMs(3)).toBe(1_800_000);
    expect(mbldTimeLimitMs(6)).toBe(3_600_000);
    expect(mbldTimeLimitMs(8)).toBe(3_600_000);
  });

  it("ranks by points, then time, then fewer unsolved", () => {
    const a = { solved: 5, attempted: 6, timeMs: 3_000_000 }; // 4 points
    const b = { solved: 4, attempted: 4, timeMs: 2_000_000 }; // 4 points, faster
    const c = { solved: 6, attempted: 6, timeMs: 3_500_000 }; // 6 points
    const d = { solved: 1, attempted: 2, timeMs: 100_000 }; // DNF
    expect([a, b, c, d].sort(compareMbld)).toEqual([c, b, a, d]);
  });

  it("formats results like a scorecard", () => {
    expect(formatMbldResult({ solved: 3, attempted: 4, timeMs: 2_430_990 })).toBe("3/4 40:30");
    expect(formatMbldResult({ solved: 1, attempted: 2, timeMs: 600_000 })).toBe("DNF (1/2 10:00)");
  });
});

/**
 * The parser that SolveEditModal, ManualTimerCore and CompetitionManualTimer
 * each carried a copy of, kept verbatim so the shared parser is proven to
 * accept exactly the same inputs.
 */
function legacyParse(input: string) {
  if (!input.trim()) return { time: null, penalty: "none", error: "Please enter a time", isDnfOnly: false };
  let cleanInput = input.trim().toLowerCase();
  let detectedPenalty: "none" | "+2" | "DNF" = "none";
  if (cleanInput === "dnf" || cleanInput === "(dnf)") return { time: null, penalty: "DNF", error: "", isDnfOnly: true };
  if (cleanInput.includes("+2") || cleanInput.includes("+ 2")) {
    detectedPenalty = "+2";
    cleanInput = cleanInput.replace(/\+\s*2/g, "").trim();
  }
  if (cleanInput.includes("(dnf)") || cleanInput.includes("dnf")) {
    detectedPenalty = "DNF";
    cleanInput = cleanInput.replace(/\(dnf\)|dnf/g, "").trim();
  }
  cleanInput = cleanInput.replace(/[()]/g, "").trim();
  if (!cleanInput) return { time: null, penalty: "DNF", error: "", isDnfOnly: true };
  const ms = (minutes: number, seconds: number) =>
    isNaN(minutes) || isNaN(seconds) || minutes < 0 || seconds < 0 || seconds >= 60
      ? { time: null, penalty: detectedPenalty, error: "Invalid time values", isDnfOnly: false }
      : { time: secondsToCentisMs(minutes * 60 + seconds), penalty: detectedPenalty, error: "", isDnfOnly: false };
  if (cleanInput.includes(":")) {
    const parts = cleanInput.split(":");
    if (parts.length !== 2) return { time: null, penalty: detectedPenalty, error: "Invalid time format. Use MM:SS.mm", isDnfOnly: false };
    const minutes = parseFloat(parts[0]);
    let secondsPart = parts[1];
    if (!secondsPart.includes(".")) {
      if (secondsPart.length === 1) secondsPart = secondsPart + ".00";
      else if (secondsPart.length === 2) secondsPart = secondsPart + ".00";
      else if (secondsPart.length === 3) secondsPart = secondsPart.slice(0, 2) + "." + secondsPart.slice(2);
      else if (secondsPart.length === 4) secondsPart = secondsPart.slice(0, 2) + "." + secondsPart.slice(2);
    }
    return ms(minutes, parseFloat(secondsPart));
  }
  if (!cleanInput.includes(".")) {
    const d = cleanInput.replace(/[^\d]/g, "");
    if (d.length === 1) cleanInput = d + ".00";
    else if (d.length === 2) cleanInput = d + ".00";
    else if (d.length === 3) cleanInput = d.slice(0, 1) + "." + d.slice(1);
    else if (d.length === 4) cleanInput = d.slice(0, 2) + "." + d.slice(2);
    else if (d.length === 5) return ms(parseFloat(d.slice(0, 1)), parseFloat(d.slice(1, 3) + "." + d.slice(3)));
    else if (d.length === 6) return ms(parseFloat(d.slice(0, 2)), parseFloat(d.slice(2, 4) + "." + d.slice(4)));
    else if (d.length >= 7) return ms(parseFloat(d.slice(0, -4)), parseFloat(d.slice(-4, -2) + "." + d.slice(-2)));
  }
  const seconds = parseFloat(cleanInput);
  if (isNaN(seconds) || seconds < 0) return { time: null, penalty: detectedPenalty, error: "Invalid time format. Use SS.mm or MM:SS.mm", isDnfOnly: false };
  return { time: secondsToCentisMs(seconds), penalty: detectedPenalty, error: "", isDnfOnly: false };
}

describe("parseManualTime matches the old manual-entry parsers", () => {
  const inputs = [
    "", "  ", "5", "12", "123", "1234", "12345", "123456", "1234567", "12345678",
    "12.34", "12.3", ".5", "0.29", "1:23.45", "1:5", "1:23", "1:234", "1:2345", "1:23456",
    "1:", ":12", "1:2:3", "1:60", "1:61.00", "12.34+2", "12.34 + 2", "12.34+", "+2",
    "DNF", "dnf", "(DNF)", "12.34(DNF)", "12.34 dnf", "DNF(12.34)", "1:23.45+2",
    "abc", "-5", "12,34", "99999", "60000", "05", "007",
  ];

  it.each(inputs)("%j", (input) => {
    const legacy = legacyParse(input);
    const parsed = parseManualTime(input);
    expect({
      time: parsed.rawMs,
      penalty: parsed.penalty,
      error: parsed.error,
      isDnfOnly: parsed.dnfOnly,
    }).toEqual(legacy);
  });

  it("truncation-safe values", () => {
    expect(parseManualTime("0.29").rawMs).toBe(290);
    expect(parseManualTime("1234").rawMs).toBe(12_340);
    expect(parseManualTime("12345").rawMs).toBe(83_450);
  });
});

describe("detectPersonalBest", async () => {
  const { detectPersonalBest } = await import("@/lib/cubing/personal-best");
  const at = (i: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, i));
  const solves = (times: number[]) =>
    times.map((finalTime, i) => ({ id: `s${i}`, finalTime, timestamp: at(i) }));

  it("detects a new single", () => {
    expect(detectPersonalBest(solves([12_000, 11_000]), "s1")).toEqual({ type: "single", value: 11_000 });
  });

  it("detects a new ao5 when the single is not a PB", () => {
    const history = solves([20_000, 9_000, 15_000, 15_000, 15_000, 15_000, 14_000, 14_000, 14_000, 10_000]);
    expect(detectPersonalBest(history, "s9")).toEqual({ type: "ao5", value: 14_000 });
  });

  it("ignores solves that are not the latest", () => {
    expect(detectPersonalBest(solves([12_000, 11_000]), "s0")).toBeNull();
  });

  it("never celebrates a DNF single", () => {
    expect(detectPersonalBest(solves([12_000, Infinity]), "s1")).toBeNull();
  });
});

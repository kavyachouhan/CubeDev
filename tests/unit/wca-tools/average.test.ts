import { describe, expect, it } from "vitest";
import {
  computeRoundResult,
  cutoffStatus,
  parseAttempt,
  parseTarget,
  possibleRange,
  requiredForTarget,
  roundedMean,
  truncateAttemptCs,
} from "@/lib/wca-tools/average";

const DNF = Infinity;

describe("truncateAttemptCs (9f1, 9f2)", () => {
  it("keeps hundredths under 10 minutes", () => {
    expect(truncateAttemptCs(59_999)).toBe(59_999);
    expect(truncateAttemptCs(1234)).toBe(1234);
  });
  it("truncates to whole seconds from 10 minutes", () => {
    expect(truncateAttemptCs(60_000)).toBe(60_000);
    expect(truncateAttemptCs(60_099)).toBe(60_000);
    expect(truncateAttemptCs(61_250)).toBe(61_200);
  });
  it("leaves DNF alone", () => {
    expect(truncateAttemptCs(DNF)).toBe(DNF);
  });
});

describe("roundedMean", () => {
  it("rounds to the nearest hundredth under 10 minutes", () => {
    expect(roundedMean(3004, 3, "time")).toBe(1001); // 1001.33
    expect(roundedMean(3005, 3, "time")).toBe(1002); // 1001.67
  });
  it("rounds to the nearest second over 10 minutes, halves up (9f2)", () => {
    expect(roundedMean(180_150, 3, "time")).toBe(60_100); // 600.50 s
    expect(roundedMean(180_147, 3, "time")).toBe(60_000); // 600.49 s
    expect(roundedMean(180_200, 3, "time")).toBe(60_100); // 600.67 s
  });
  it("returns 100 × the mean for moves, rounded", () => {
    expect(roundedMean(92, 3, "moves")).toBe(3067); // 30.666…
    expect(roundedMean(91, 3, "moves")).toBe(3033); // 30.333…
    expect(roundedMean(90, 3, "moves")).toBe(3000);
  });
});

describe("computeRoundResult", () => {
  it("averages the middle three of five (9f8)", () => {
    expect(computeRoundResult("ao5", [1000, 1100, 1200, 1300, 1400])).toBe(1200);
    expect(computeRoundResult("ao5", [1400, 1000, 1300, 1100, 1200])).toBe(1200);
  });
  it("lets one DNF count as the worst attempt (9f9)", () => {
    expect(computeRoundResult("ao5", [DNF, 1000, 1100, 1200, 900])).toBe(1100);
  });
  it("makes the average DNF with two DNFs (9f9)", () => {
    expect(computeRoundResult("ao5", [DNF, 1000, DNF, 1200, 900])).toBe(DNF);
  });
  it("makes a mean of 3 DNF with any DNF (9f11)", () => {
    expect(computeRoundResult("mo3", [1000, DNF, 1200])).toBe(DNF);
    expect(computeRoundResult("mo3", [1000, 1100, 1200])).toBe(1100);
  });
  it("takes the best in best-of formats, DNF being worst (9f7)", () => {
    expect(computeRoundResult("bo3", [DNF, 1500, 1400])).toBe(1400);
    expect(computeRoundResult("bo2", [DNF, DNF])).toBe(DNF);
    expect(computeRoundResult("bo1", [2000])).toBe(2000);
  });
  it("computes Fewest Moves means × 100", () => {
    expect(computeRoundResult("mo3", [30, 31, 31], "moves")).toBe(3067);
    expect(computeRoundResult("bo3", [30, 28, DNF], "moves")).toBe(28);
  });
  it("returns null for the wrong number of attempts", () => {
    expect(computeRoundResult("ao5", [1000, 1100])).toBeNull();
  });
});

describe("possibleRange", () => {
  it("gives best and worst possible with one attempt left", () => {
    expect(possibleRange("ao5", [1000, 1100, 1200, 1300])).toEqual({ best: 1100, worst: 1200 });
  });
  it("shows a DNF worst case when a DNF is already counting", () => {
    expect(possibleRange("ao5", [DNF, 1100, 1200, 1300])).toEqual({ best: 1200, worst: DNF });
  });
  it("needs exactly one attempt left", () => {
    expect(possibleRange("ao5", [1000, 1100])).toBeNull();
  });
});

describe("requiredForTarget", () => {
  const four = [1000, 1100, 1200, 1300];

  it("finds the exact slowest last attempt that still makes the target", () => {
    // (1100 + 1200 + x) / 3 < 11.50 → x = 11.48 gives 11.49; 11.49 gives 11.50.
    expect(requiredForTarget("ao5", four, 1150, { strict: true })).toEqual({
      kind: "max",
      value: 1148,
    });
    // Equal counts: 11.51 gives (11.00 + 12.00 + 11.51) / 3 = 11.503 → 11.50.
    expect(requiredForTarget("ao5", four, 1150, { strict: false })).toEqual({
      kind: "max",
      value: 1151,
    });
  });
  it("reports a guaranteed target", () => {
    expect(requiredForTarget("ao5", four, 1300, { strict: true })).toEqual({ kind: "guaranteed" });
  });
  it("reports an impossible target", () => {
    expect(requiredForTarget("ao5", four, 1100, { strict: true })).toEqual({ kind: "impossible" });
  });
  it("works for means and moves", () => {
    // (10.00 + 10.00 + 10.01) / 3 = 10.0033 → 10.00; 10.02 gives 10.0067 → 10.01.
    expect(requiredForTarget("mo3", [1000, 1000], 1000)).toEqual({ kind: "max", value: 1001 });
    // (30 + 31 + x) / 3 < 30.00 → x ≤ 28 (29.67 < 30; 29 gives 30.00).
    expect(requiredForTarget("mo3", [30, 31], 3000, { unit: "moves", strict: true })).toEqual({
      kind: "max",
      value: 28,
    });
  });
  it("returns whole seconds for a requirement over 10 minutes", () => {
    const result = requiredForTarget("mo3", [60_000, 60_000], 61_000, { strict: true });
    expect(result?.kind).toBe("max");
    if (result?.kind === "max") expect(result.value % 100).toBe(0);
  });
  it("needs exactly one attempt left", () => {
    expect(requiredForTarget("ao5", [1000], 1000)).toBeNull();
  });
});

describe("cutoffStatus", () => {
  it("is met only by a result strictly under the cutoff", () => {
    expect(cutoffStatus([1000, null], 1000, 2)).toBe("pending");
    expect(cutoffStatus([1000, 999], 1000, 2)).toBe("met");
  });
  it("is missed once the cutoff attempts are used", () => {
    expect(cutoffStatus([1200, DNF, null], 1000, 2)).toBe("missed");
  });
  it("ignores attempts after the cutoff window", () => {
    expect(cutoffStatus([1200, 900], 1000, 1)).toBe("missed");
  });
});

describe("parseAttempt", () => {
  it("parses times to centiseconds", () => {
    expect(parseAttempt("12.34", "time")).toEqual({ ok: true, value: 1234 });
    expect(parseAttempt("1:02.50", "time")).toEqual({ ok: true, value: 6250 });
    expect(parseAttempt("1234", "time")).toEqual({ ok: true, value: 1234 });
  });
  it("adds +2 penalties", () => {
    expect(parseAttempt("12.34+2", "time")).toEqual({ ok: true, value: 1434 });
  });
  it("truncates attempts of 10 minutes or more", () => {
    expect(parseAttempt("10:00.99", "time")).toEqual({ ok: true, value: 60_000 });
  });
  it("handles DNF, DNS and empty", () => {
    expect(parseAttempt("DNF", "time")).toEqual({ ok: true, value: DNF, label: "DNF" });
    expect(parseAttempt("dns", "moves")).toEqual({ ok: true, value: DNF, label: "DNS" });
    expect(parseAttempt("  ", "time")).toEqual({ ok: true, value: null });
  });
  it("rejects invalid input", () => {
    expect(parseAttempt("abc", "time").ok).toBe(false);
    expect(parseAttempt("12.3x", "time").ok).toBe(false);
    expect(parseAttempt("12..3", "time").ok).toBe(false);
    expect(parseAttempt("1:75.00", "time").ok).toBe(false);
    expect(parseAttempt("81", "moves").ok).toBe(false);
    expect(parseAttempt("0", "moves").ok).toBe(false);
    expect(parseAttempt("28.5", "moves").ok).toBe(false);
  });
  it("accepts moves", () => {
    expect(parseAttempt("28", "moves")).toEqual({ ok: true, value: 28 });
  });
});

describe("parseTarget", () => {
  it("parses time targets", () => {
    expect(parseTarget("10.00", "time", "ao5")).toEqual({ ok: true, value: 1000 });
    expect(parseTarget("10.00+2", "time", "ao5").ok).toBe(false);
  });
  it("parses move means × 100 and move singles", () => {
    expect(parseTarget("30.33", "moves", "mo3")).toEqual({ ok: true, value: 3033 });
    expect(parseTarget("30", "moves", "bo3")).toEqual({ ok: true, value: 30 });
    expect(parseTarget("30.5", "moves", "bo3").ok).toBe(false);
  });
  it("treats empty as no target", () => {
    expect(parseTarget("", "time", "ao5")).toEqual({ ok: true, value: null });
  });
});

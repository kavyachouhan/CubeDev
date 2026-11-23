import { describe, expect, it } from "vitest";
import {
  decodeMulti,
  formatCentiseconds,
  formatWcaValue,
} from "@/lib/wca-tools/result-format";

describe("formatCentiseconds", () => {
  it("formats seconds, minutes and hours", () => {
    expect(formatCentiseconds(987)).toBe("9.87");
    expect(formatCentiseconds(5)).toBe("0.05");
    expect(formatCentiseconds(6234)).toBe("1:02.34");
    expect(formatCentiseconds(60_000)).toBe("10:00.00");
    expect(formatCentiseconds(372_345)).toBe("1:02:03.45");
  });
});

describe("formatWcaValue", () => {
  it("formats special values", () => {
    expect(formatWcaValue(-1, "333", "single")).toBe("DNF");
    expect(formatWcaValue(-2, "333", "single")).toBe("DNS");
    expect(formatWcaValue(0, "333", "single")).toBe("—");
    expect(formatWcaValue(null, "333", "average")).toBe("—");
  });
  it("shows FMC singles as move counts and averages to two decimals", () => {
    expect(formatWcaValue(16, "333fm", "single")).toBe("16");
    expect(formatWcaValue(2533, "333fm", "average")).toBe("25.33");
    expect(formatWcaValue(2400, "333fm", "average")).toBe("24.00");
  });
  it("decodes Multi-Blind", () => {
    expect(formatWcaValue(380_350_302, "333mbf", "single")).toBe("63/65 58:23");
  });
});

describe("decodeMulti", () => {
  it("decodes the current format", () => {
    expect(decodeMulti(380_350_302)).toEqual({
      solved: 63,
      attempted: 65,
      points: 61,
      seconds: 3503,
    });
  });
  it("handles an unknown time", () => {
    expect(decodeMulti(899_999_900)).toEqual({
      solved: 10,
      attempted: 10,
      points: 10,
      seconds: null,
    });
  });
  it("decodes the legacy format", () => {
    // 1SSAATTTTT: solved 99-89=10, attempted 12, 3000 s
    expect(decodeMulti(1_891_203_000)).toEqual({
      solved: 10,
      attempted: 12,
      points: 8,
      seconds: 3000,
    });
  });
  it("rejects non-results", () => {
    expect(decodeMulti(-1)).toBeNull();
    expect(decodeMulti(0)).toBeNull();
    expect(decodeMulti(1.5)).toBeNull();
  });
});

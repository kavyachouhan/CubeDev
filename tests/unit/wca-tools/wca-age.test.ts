import { describe, expect, it } from "vitest";
import {
  calculateWcaAge,
  formatDisplayDate,
  localIsoDate,
  parseIsoDate,
} from "@/lib/wca-tools/wca-age";

describe("calculateWcaAge", () => {
  it("doesn't count a year until the anniversary", () => {
    const age = calculateWcaAge("2010-06-15", "2011-06-14");
    expect(age).toMatchObject({
      years: 0,
      isAnniversary: false,
      nextAnniversary: "2011-06-15",
      nextYears: 1,
      daysUntilNext: 1,
    });
  });

  it("counts the year on the anniversary itself", () => {
    expect(calculateWcaAge("2010-06-15", "2011-06-15")).toMatchObject({
      years: 1,
      isAnniversary: true,
      nextAnniversary: "2011-06-15",
      daysUntilNext: 0,
    });
  });

  it("looks ahead to next year after the anniversary", () => {
    expect(calculateWcaAge("2010-06-15", "2015-12-01")).toMatchObject({
      years: 5,
      nextAnniversary: "2016-06-15",
      nextYears: 6,
    });
  });

  it("doesn't treat the first competition day as an anniversary", () => {
    expect(calculateWcaAge("2010-06-15", "2010-06-15")).toMatchObject({
      years: 0,
      isAnniversary: false,
      nextAnniversary: "2011-06-15",
      daysUntilNext: 365,
      daysSinceFirst: 0,
    });
  });

  it("uses 28 February for a 29 February start in non-leap years", () => {
    expect(calculateWcaAge("2012-02-29", "2013-02-27")).toMatchObject({
      years: 0,
      nextAnniversary: "2013-02-28",
    });
    expect(calculateWcaAge("2012-02-29", "2013-02-28")).toMatchObject({
      years: 1,
      isAnniversary: true,
    });
    expect(calculateWcaAge("2012-02-29", "2016-02-29")).toMatchObject({
      years: 4,
      isAnniversary: true,
    });
  });

  it("returns null for invalid or future dates", () => {
    expect(calculateWcaAge("2013-02-30", "2014-01-01")).toBeNull();
    expect(calculateWcaAge("2030-01-01", "2014-01-01")).toBeNull();
    expect(calculateWcaAge("not a date", "2014-01-01")).toBeNull();
  });
});

describe("date helpers", () => {
  it("validates ISO dates", () => {
    expect(parseIsoDate("2024-02-29")).toEqual({ year: 2024, month: 2, day: 29 });
    expect(parseIsoDate("2023-02-29")).toBeNull();
    expect(parseIsoDate("2023-2-1")).toBeNull();
  });
  it("formats dates without time-zone drift", () => {
    expect(formatDisplayDate("2009-07-18")).toBe("18 Jul 2009");
    expect(formatDisplayDate("oops")).toBe("oops");
  });
  it("reads the local date", () => {
    expect(localIsoDate(new Date(2024, 0, 5, 23, 59))).toBe("2024-01-05");
  });
});

import { describe, expect, it, vi } from "vitest";
import { formatPageSummary, getPageRange } from "@/lib/pagination";

describe("getPageRange", () => {
  it("returns the slice bounds for a middle page", () => {
    expect(getPageRange(2, 40, 15)).toEqual({
      page: 2,
      totalPages: 3,
      start: 15,
      end: 30,
    });
  });

  it("caps the last page's end at the total", () => {
    expect(getPageRange(3, 40, 15)).toMatchObject({ start: 30, end: 40 });
  });

  it("clamps a page past the end after the list shrinks", () => {
    expect(getPageRange(9, 20, 10)).toMatchObject({ page: 2, start: 10, end: 20 });
  });

  it("clamps zero, negative and NaN pages to 1", () => {
    for (const p of [0, -3, Number.NaN]) {
      expect(getPageRange(p, 20, 10).page).toBe(1);
    }
  });

  it("treats an empty list as page 1 of 1 with an empty slice", () => {
    expect(getPageRange(4, 0, 10)).toEqual({
      page: 1,
      totalPages: 1,
      start: 0,
      end: 0,
    });
  });

  it("survives a non-positive page size instead of dividing by zero", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(getPageRange(2, 3, 0)).toMatchObject({ totalPages: 3, start: 1, end: 2 });
    spy.mockRestore();
  });
});

describe("formatPageSummary", () => {
  it("formats a 1-based inclusive range", () => {
    expect(formatPageSummary({ start: 0, end: 12 }, 40, "cubers")).toBe(
      "Showing 1–12 of 40 cubers",
    );
  });

  it("says nothing matched for an empty list", () => {
    expect(formatPageSummary({ start: 0, end: 0 }, 0, "rooms")).toBe("No rooms");
  });
});

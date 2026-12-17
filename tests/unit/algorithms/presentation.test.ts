import { describe, expect, it } from "vitest";
import { dueInDays, localDay } from "@/lib/algorithms/day";
import { formatDue, formatInterval } from "@/lib/algorithms/format";
import { parsePracticeParams, practiceHref } from "@/lib/algorithms/practice-url";

const parse = (query: string) => parsePracticeParams(new URLSearchParams(query));

describe("practice URLs", () => {
  it("round-trip", () => {
    const request = { mode: "custom" as const, caseIds: ["a", "b"] };
    expect(parse(practiceHref(request).split("?")[1])).toMatchObject(request);
    expect(parse(practiceHref({ mode: "due", ignoreLimit: true }).split("?")[1]).ignoreLimit).toBe(true);
  });

  it.each([
    ["", "due"],
    ["mode=srs", "due"],
    ["mode=drill&type=blind", "weak"],
    ["mode=infinite&case=t-perm", "due"],
    ["mode=nonsense", "due"],
  ])("old URL %s opens %s", (query, mode) => {
    expect(parse(query).mode).toBe(mode);
  });

  it("keeps old custom set links working", () => {
    expect(parse("mode=custom&setId=abc&type=rec")).toMatchObject({ mode: "custom", customSetId: "abc" });
  });
});

describe("formatting", () => {
  const day = localDay(new Date(2026, 4, 13, 12));
  it("describes due dates in calendar terms", () => {
    expect(formatDue(day.start - 1, day)).toBe("today");
    expect(formatDue(dueInDays(day, 1), day)).toBe("tomorrow");
    expect(formatDue(dueInDays(day, 2), day)).toBe(
      new Date(2026, 4, 15).toLocaleDateString(undefined, { weekday: "long" }),
    );
    expect(formatDue(dueInDays(day, 20), day)).toBe(
      new Date(2026, 5, 2).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    );
  });
  it("describes grade outcomes", () => {
    expect(formatInterval({ days: 0, scheduled: true })).toBe("This session");
    expect(formatInterval({ days: 1, scheduled: true })).toBe("Tomorrow");
    expect(formatInterval({ days: 9, scheduled: true })).toBe("9 days");
    expect(formatInterval({ days: 9, scheduled: false })).toBe("No change");
  });
});

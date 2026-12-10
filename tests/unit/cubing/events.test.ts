import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  EVENTS,
  getEvent,
  getEventName,
  groupEventsByStatus,
  isOfficialEvent,
  normalizeEventId,
} from "@/lib/cubing/events";

describe("event registry", () => {
  it("has unique ids and aliases", () => {
    const keys = EVENTS.flatMap((e) => [e.id, ...(e.aliases ?? [])]);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("has an icon file for every event", () => {
    for (const event of EVENTS) {
      const file = path.join(process.cwd(), "public", event.icon);
      expect(existsSync(file), `${event.id}: ${event.icon}`).toBe(true);
    }
  });

  it("only uses scramble ids and puzzles the installed cubing.js supports", async () => {
    const { eventInfo, puzzles } = await import("cubing/puzzles");
    for (const event of EVENTS) {
      const info = eventInfo(event.cubingEventId);
      expect(info, event.id).toBeTruthy();
      expect(info?.puzzleID, event.id).toBe(event.puzzleId);
      expect(puzzles[event.puzzleId], event.id).toBeTruthy();
    }
  });

  it("resolves legacy Timer ids to WCA ids", () => {
    expect(normalizeEventId("333bld")).toBe("333bf");
    expect(normalizeEventId("444bld")).toBe("444bf");
    expect(normalizeEventId("555bld")).toBe("555bf");
    expect(normalizeEventId("333mbld")).toBe("333mbf");
    expect(normalizeEventId("sqrs")).toBe("sq1");
    expect(normalizeEventId("333")).toBe("333");
    expect(normalizeEventId("333ft")).toBe("333ft"); // unknown ids pass through
  });

  it("previews 4x4 BLD and 5x5 BLD on the right puzzle, whatever id is used", () => {
    // Regression: the Timer used 444bld/555bld, which the preview map did not
    // know, so both rendered a 3x3x3.
    expect(getEvent("444bld")?.puzzleId).toBe("4x4x4");
    expect(getEvent("444bf")?.puzzleId).toBe("4x4x4");
    expect(getEvent("555bld")?.puzzleId).toBe("5x5x5");
    expect(getEvent("555bf")?.puzzleId).toBe("5x5x5");
  });

  it("names events in short and long form", () => {
    expect(getEventName("444bf")).toBe("4x4 BLD");
    expect(getEventName("444bld", "long")).toBe("4x4x4 Blindfolded");
    expect(getEventName("weird")).toBe("weird");
  });

  it("marks blindfolded events as having no inspection under WCA rules", () => {
    for (const id of ["333bf", "444bf", "555bf", "333mbf"]) {
      expect(getEvent(id)?.wcaRules.inspection, id).toBe(false);
    }
    expect(getEvent("333")?.wcaRules.inspection).toBe(true);
    expect(getEvent("333mbf")?.wcaRules.timeLimit).toBe("mbld");
  });
});

describe("FTO lifecycle", () => {
  const fto = getEvent("fto")!;

  it("exists with its own scrambler and preview", () => {
    expect(fto).toMatchObject({ cubingEventId: "fto", puzzleId: "fto" });
  });

  it("is unofficial before 2 January 2027 and official from then", () => {
    expect(isOfficialEvent(fto, new Date("2026-10-08T12:00:00Z"))).toBe(false);
    expect(isOfficialEvent(fto, new Date("2027-01-01T23:59:59Z"))).toBe(false);
    expect(isOfficialEvent(fto, new Date("2027-01-02T00:00:00Z"))).toBe(true);
  });

  it("moves from the unofficial group to the official group by date", () => {
    const before = groupEventsByStatus(new Date("2026-12-31T00:00:00Z"));
    expect(before.unofficial.map((e) => e.id)).toEqual(["fto"]);
    const after = groupEventsByStatus(new Date("2027-01-02T00:00:00Z"));
    expect(after.unofficial).toEqual([]);
    expect(after.official.map((e) => e.id)).toContain("fto");
  });
});

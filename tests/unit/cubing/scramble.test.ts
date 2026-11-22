import { describe, expect, it } from "vitest";
import { Alg } from "cubing/alg";
import { puzzles } from "cubing/puzzles";
import { EVENTS, MBLD_LIMITS, clampMbldCubes, getEvent } from "@/lib/cubing/events";
import {
  createLatestRequestGuard,
  generateScramble,
  generateScrambles,
  isResizedSet,
  joinScrambles,
  splitScrambles,
} from "@/lib/cubing/scramble";

/** Applies a scramble to the event's preview puzzle; throws on a bad move. */
async function applyOnPreviewPuzzle(eventId: string, scramble: string) {
  const event = getEvent(eventId)!;
  const kpuzzle = await puzzles[event.puzzleId].kpuzzle();
  return kpuzzle.defaultPattern().applyAlg(new Alg(scramble));
}

describe("generateScramble", () => {
  // Every registry event gets a scramble that is valid on the puzzle its
  // preview shows. This covers the 4x4 BLD / 5x5 BLD previews and FTO.
  it.each(EVENTS.filter((e) => e.puzzleId !== "clock" && e.puzzleId !== "square1").map((e) => e.id))(
    "%s scrambles apply on the preview puzzle",
    async (id) => {
      const scramble = await generateScramble(id);
      expect(scramble.trim().length).toBeGreaterThan(0);
      const pattern = await applyOnPreviewPuzzle(id, scramble);
      expect(pattern.isIdentical(pattern.kpuzzle.defaultPattern())).toBe(false);
    },
    60_000,
  );

  it.each(["clock", "sq1"])("%s scrambles parse", async (id) => {
    const scramble = await generateScramble(id);
    expect(() => new Alg(scramble)).not.toThrow();
  }, 60_000);

  it("generates 4x4 BLD and 5x5 BLD scrambles from their legacy Timer ids", async () => {
    for (const id of ["444bld", "555bld"]) {
      const scramble = await generateScramble(id);
      await expect(applyOnPreviewPuzzle(id, scramble)).resolves.toBeTruthy();
      // wide moves prove it is not a 3x3 scramble
      expect(scramble).toMatch(/w/);
    }
  }, 120_000);

  it("keeps 2x2 scrambles WCA-valid random-state (4b3b)", async () => {
    const { experimentalSolve2x2x2 } = await import("cubing/search");
    for (let i = 0; i < 5; i++) {
      const scramble = await generateScramble("222");
      // cubing.js uses U/F/L/R (TNoodle uses R/U/F); both are legal moves.
      for (const move of scramble.split(" ")) expect(move[0]).toMatch(/[UFLR]/);
      const pattern = await applyOnPreviewPuzzle("222", scramble);
      const solution = await experimentalSolve2x2x2(pattern);
      expect(solution.experimentalNumChildAlgNodes()).toBeGreaterThanOrEqual(4);
    }
  }, 120_000);

  it("rejects unknown events instead of falling back to 3x3", async () => {
    await expect(generateScramble("not-an-event")).rejects.toThrow(/Unknown event/);
  });

  it("rejects unknown scramble variants", async () => {
    await expect(generateScramble("333", { variant: "nope" })).rejects.toThrow(/variant/);
  });
});

describe("Multi-Blind scrambles", () => {
  it("generates n distinct oriented 3x3 scrambles", async () => {
    const scrambles = await generateScrambles("333mbf", 4);
    expect(scrambles).toHaveLength(4);
    expect(new Set(scrambles).size).toBe(4);
    for (const s of scrambles) await applyOnPreviewPuzzle("333mbf", s);
  }, 120_000);

  it("round-trips through the stored multi-line format", () => {
    const joined = joinScrambles(["R U", "F D"]);
    expect(joined).toBe("R U\nF D");
    expect(splitScrambles(joined)).toEqual(["R U", "F D"]);
    expect(splitScrambles("R U F")).toEqual(["R U F"]);
  });

  it("clamps the cube counter to the WCA minimum and the app maximum", () => {
    expect(clampMbldCubes(1)).toBe(MBLD_LIMITS.min);
    expect(clampMbldCubes(2)).toBe(2);
    expect(clampMbldCubes(7.6)).toBe(7);
    expect(clampMbldCubes(1000)).toBe(MBLD_LIMITS.max);
    expect(clampMbldCubes(NaN)).toBe(MBLD_LIMITS.min);
  });
});

describe("isResizedSet", () => {
  const set = (...lines: string[]) => joinScrambles(lines);

  it("treats added or removed cubes at the end as the same set", () => {
    expect(isResizedSet(set("R U", "F D"), set("R U", "F D", "L B"))).toBe(true);
    expect(isResizedSet(set("R U", "F D", "L B"), set("R U", "F D"))).toBe(true);
  });

  it("treats a different set, or no change, as not a resize", () => {
    expect(isResizedSet(set("R U", "F D"), set("L B", "F D", "R U"))).toBe(false);
    expect(isResizedSet(set("R U", "F D"), set("R U", "F D"))).toBe(false);
    expect(isResizedSet("", set("R U"))).toBe(false);
    expect(isResizedSet(set("R U"), "")).toBe(false);
  });
});

describe("createLatestRequestGuard", () => {
  it("drops results from a request started before an event change", async () => {
    const guard = createLatestRequestGuard();
    const applied: string[] = [];
    const request = (event: string, delay: number) => {
      const token = guard.next();
      return new Promise<void>((resolve) =>
        setTimeout(() => {
          if (guard.isCurrent(token)) applied.push(event);
          resolve();
        }, delay),
      );
    };
    // The slow 3x3 request resolves after the user switched to 4x4 BLD.
    const slow = request("333", 30);
    const fast = request("444bf", 5);
    await Promise.all([slow, fast]);
    expect(applied).toEqual(["444bf"]);
  });

  it("cancel invalidates everything outstanding", () => {
    const guard = createLatestRequestGuard();
    const token = guard.next();
    guard.cancel();
    expect(guard.isCurrent(token)).toBe(false);
  });
});

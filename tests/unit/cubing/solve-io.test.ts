import { describe, expect, it } from "vitest";
import { reviveSolve, serializeSolve } from "@/lib/cubing/solve-io";
import { csTimerPenalty, parseTimeToMs } from "@/components/timer/ImportModal";

describe("reviveSolve", () => {
  it("restores a DNF whose Infinity became null in JSON", () => {
    const cached = JSON.parse(
      JSON.stringify({ time: 12_000, penalty: "DNF", finalTime: Infinity, event: "333" }),
    );
    expect(cached.finalTime).toBeNull();
    expect(reviveSolve(cached).finalTime).toBe(Infinity);
  });

  it("recomputes the final time from the raw facts", () => {
    expect(reviveSolve({ time: 10_000, penalty: "+2", inspectionPenalty: "+2", finalTime: 1 }).finalTime).toBe(14_000);
    expect(reviveSolve({ time: 10_000, penalty: "none", mbld: { solved: 1, attempted: 2 } }).finalTime).toBe(Infinity);
  });

  it("normalizes legacy event ids", () => {
    expect(reviveSolve({ time: 1, event: "555bld" }).event).toBe("555bf");
    expect(reviveSolve({ time: 1, event: "333ft" }).event).toBe("333ft");
  });

  it("drops invalid penalty values", () => {
    const solve = reviveSolve({ time: 1_000, penalty: "weird", inspectionPenalty: 5 });
    expect(solve.penalty).toBe("none");
    expect(solve.inspectionPenalty).toBeUndefined();
  });
});

describe("cubedev-v2 export round trip", () => {
  it("writes DNF explicitly and reads it back with every field", () => {
    const solves = [
      { time: 10_000, penalty: "none" as const, inspectionPenalty: "+2" as const, finalTime: 12_000, event: "333" },
      { time: 0, penalty: "none" as const, inspectionPenalty: "DNF" as const, finalTime: Infinity, event: "333" },
      { time: 900_000, penalty: "none" as const, mbld: { solved: 3, attempted: 4 }, finalTime: 900_000, event: "333mbf" },
    ];
    const file = JSON.parse(JSON.stringify(solves.map((s) => serializeSolve(s))));
    expect(file[1].finalTime).toBe("DNF");
    const back = file.map(reviveSolve);
    expect(back.map((s: { finalTime: number }) => s.finalTime)).toEqual([12_000, Infinity, 900_000]);
    expect(back[0].inspectionPenalty).toBe("+2");
    expect(back[2].mbld).toEqual({ solved: 3, attempted: 4 });
  });

  it("still reads a v1 file (null DNF, no new fields)", () => {
    const v1 = { time: 10_000, penalty: "DNF", finalTime: null, event: "333bld" };
    expect(reviveSolve(v1)).toMatchObject({ finalTime: Infinity, event: "333bf" });
  });
});

describe("importing other timers", () => {
  it("maps csTimer penalties, including +4", () => {
    expect(csTimerPenalty(0)).toEqual({ penalty: "none" });
    expect(csTimerPenalty(-1)).toEqual({ penalty: "DNF" });
    expect(csTimerPenalty(2000)).toEqual({ penalty: "+2" });
    expect(csTimerPenalty(4000)).toEqual({ penalty: "+2", inspectionPenalty: "+2" });
    const plus4 = reviveSolve({ time: 10_000, ...csTimerPenalty(4000) });
    expect(plus4.finalTime).toBe(14_000);
  });

  it("parses +2 and +4 suffixes in text exports", () => {
    expect(parseTimeToMs("12.34+")).toMatchObject({ time: 12_340, penalty: "+2" });
    expect(parseTimeToMs("12.34+2")).toMatchObject({ time: 12_340, penalty: "+2" });
    expect(parseTimeToMs("12.34+4")).toEqual({ time: 12_340, penalty: "+2", inspectionPenalty: "+2" });
    expect(parseTimeToMs("DNF(12.34)")).toMatchObject({ penalty: "DNF" });
  });

  it("maps cubedesk cube types through the registry", () => {
    expect(reviveSolve({ time: 1, event: "sqrs" }).event).toBe("sq1");
    expect(reviveSolve({ time: 1, event: "444bf" }).event).toBe("444bf");
  });
});

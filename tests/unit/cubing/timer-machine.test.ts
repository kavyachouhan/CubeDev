import { describe, expect, it } from "vitest";
import { computeFinalTime } from "@/lib/cubing/penalty";
import {
  INITIAL_TIMER_STATE,
  WCA_INSPECTION,
  inspectionDisplay,
  isTimerActive,
  timerReducer,
  type TimerAction,
  type TimerConfig,
  type TimerState,
} from "@/lib/cubing/timer-machine";
import { keyToTimerAction } from "@/lib/cubing/timer-keys";
import {
  DEFAULT_HOLD_MS,
  clampHoldMs,
  resolveTimerConfig,
  wcaEventRulesActive,
  type TimerModule,
} from "@/lib/cubing/timer-presets";

/** Runs actions through the reducer and returns the final state. */
function run(config: TimerConfig, actions: TimerAction[], from = INITIAL_TIMER_STATE) {
  return actions.reduce<TimerState>((s, a) => timerReducer(s, a, config), from);
}

const press = (at: number): TimerAction => ({ type: "PRESS", at });
const release = (at: number): TimerAction => ({ type: "RELEASE", at });
const tick = (at: number): TimerAction => ({ type: "TICK", at });

const noInspection: TimerConfig = { holdMs: 300, inspection: null };
const wca: TimerConfig = { holdMs: 300, inspection: WCA_INSPECTION };

describe("hold to start", () => {
  it("starts after the hold delay", () => {
    const s = run(noInspection, [press(0), tick(300), release(400)]);
    expect(s.phase).toBe("running");
    expect(s.startAt).toBe(400);
  });

  it("goes back to idle when released too early", () => {
    expect(run(noInspection, [press(0), tick(100), release(200)]).phase).toBe("idle");
  });

  it("reaches ready on release even without a tick in between", () => {
    expect(run(noInspection, [press(0), release(500)]).phase).toBe("running");
  });

  it("starts instantly with a zero hold delay", () => {
    const s = run({ holdMs: 0, inspection: null }, [press(0)]);
    expect(s.phase).toBe("ready");
  });

  it("stops on the next press and records the raw time", () => {
    const s = run(noInspection, [press(0), release(300), press(12_640)]);
    expect(s.phase).toBe("stopped");
    expect(s.result).toEqual({
      rawMs: 12_340,
      inspectionPenalty: "none",
      inspectionElapsedMs: null,
      endedBy: "stop",
    });
  });

  it("ignores the release of the stopping press, then starts a new attempt", () => {
    const stopped = run(noInspection, [press(0), release(300), press(5_000), release(5_100)]);
    expect(stopped.phase).toBe("stopped");
    const next = run(noInspection, [press(6_000)], stopped);
    expect(next.phase).toBe("holding");
    expect(next.result).toBeNull();
  });
});

describe("WCA inspection", () => {
  // inspection starts on the first release at t=100
  const begin = [press(0), release(100)];

  it("starts inspection on release, then needs the hold to start", () => {
    const s = run(wca, begin);
    expect(s.phase).toBe("inspection");
    expect(s.inspectionStartAt).toBe(100);
    const held = run(wca, [...begin, press(5_000)]);
    expect(held.phase).toBe("holding");
    expect(run(wca, [...begin, press(5_000), release(5_100)]).phase).toBe("inspection");
  });

  it("is clean when the solve starts under 15 s", () => {
    const s = run(wca, [...begin, press(14_000), tick(14_300), release(15_099)]);
    expect(s.phase).toBe("running");
    expect(s.inspectionPenalty).toBe("none");
  });

  it("is +2 when the solve starts at 15 s or later (A4d1)", () => {
    const s = run(wca, [...begin, press(14_000), release(15_100)]);
    expect(s.inspectionPenalty).toBe("+2");
    const stopped = run(wca, [press(25_100)], s);
    expect(stopped.result?.inspectionPenalty).toBe("+2");
    expect(stopped.result?.rawMs).toBe(10_000);
    expect(stopped.result?.inspectionElapsedMs).toBe(15_000);
  });

  it("ends the attempt as DNF at 17 s, exactly once (A4d2)", () => {
    const s = run(wca, [...begin, tick(17_099)]);
    expect(s.phase).toBe("inspection");
    const dnf = run(wca, [tick(17_100)], s);
    expect(dnf.phase).toBe("stopped");
    expect(dnf.result).toMatchObject({ rawMs: 0, inspectionPenalty: "DNF", endedBy: "inspection-dnf" });
    // further ticks and releases do not produce another result
    const later = run(wca, [tick(18_000), release(18_100)], dnf);
    expect(later.result).toBe(dnf.result);
  });

  it("applies the DNF even while the start is being held", () => {
    const s = run(wca, [...begin, press(16_000), tick(17_200)]);
    expect(s.result?.inspectionPenalty).toBe("DNF");
  });

  it("shows seconds left, then +2, then DNF", () => {
    const s = run(wca, begin);
    expect(inspectionDisplay(s, 100, wca)).toBe("15");
    expect(inspectionDisplay(s, 7_200, wca)).toBe("8");
    expect(inspectionDisplay(s, 15_200, wca)).toBe("+2");
    expect(inspectionDisplay(s, 17_200, wca)).toBe("DNF");
  });
});

describe("trainer countdown (autostart, no penalties)", () => {
  const trainer = resolveTimerConfig("trainer", "333", { holdMs: 300 });

  it("starts the solve when the countdown ends, without a penalty", () => {
    const s = run(trainer, [press(0), release(100), tick(15_200)]);
    expect(s.phase).toBe("running");
    expect(s.startAt).toBe(15_100);
    expect(s.inspectionPenalty).toBe("none");
    expect(run(trainer, [press(20_100)], s).result?.rawMs).toBe(5_000);
  });

  it("never DNFs", () => {
    const s = run(trainer, [press(0), release(100), tick(60_000)]);
    expect(s.result).toBeNull();
  });
});

describe("Multi-Blind time limit (H1b1)", () => {
  const mbld: TimerConfig = { holdMs: 0, inspection: null, timeLimit: { ms: 1_200_000 } };

  it("stops and scores at the limit, using the limit as the time", () => {
    const s = run(mbld, [press(0), release(0), tick(1_200_500)]);
    expect(s.phase).toBe("stopped");
    expect(s.result).toMatchObject({ rawMs: 1_200_000, endedBy: "time-limit", inspectionPenalty: "none" });
  });

  it("stops normally before the limit", () => {
    expect(run(mbld, [press(0), release(0), press(900_000)]).result?.rawMs).toBe(900_000);
  });
});

describe("isTimerActive", () => {
  it("is true from the first press until the solve stops", () => {
    expect(isTimerActive(INITIAL_TIMER_STATE)).toBe(false);
    expect(isTimerActive(run(wca, [press(0)]))).toBe(true);
    expect(isTimerActive(run(wca, [press(0), release(100)]))).toBe(true);
    expect(isTimerActive(run(noInspection, [press(0), release(400)]))).toBe(true);
    expect(isTimerActive(run(noInspection, [press(0), release(400), press(900)]))).toBe(false);
  });
});

describe("keyToTimerAction", () => {
  const down = (code: string, extra = {}) => ({ type: "keydown" as const, code, ...extra });
  const up = (code: string) => ({ type: "keyup" as const, code });

  it("Space presses and releases", () => {
    expect(keyToTimerAction(down("Space"), "idle")).toBe("press");
    expect(keyToTimerAction(up("Space"), "holding")).toBe("release");
  });

  it("any key stops a running solve", () => {
    expect(keyToTimerAction(down("KeyS"), "running")).toBe("press");
    expect(keyToTimerAction(down("KeyD", { altKey: true, shiftKey: true }), "running")).toBe("press");
  });

  it("other keys and modified Space never arm the timer", () => {
    expect(keyToTimerAction(down("KeyP", { altKey: true }), "idle")).toBeNull();
    expect(keyToTimerAction(down("Space", { altKey: true }), "idle")).toBeNull();
    expect(keyToTimerAction(down("Space", { ctrlKey: true }), "stopped")).toBeNull();
    expect(keyToTimerAction(down("Space", { metaKey: true }), "inspection")).toBeNull();
  });

  it("ignores key repeat", () => {
    expect(keyToTimerAction(down("Space", { repeat: true }), "holding")).toBeNull();
  });
});

describe("resolveTimerConfig: module rules", () => {
  it("defaults the hold delay to 300 ms and clamps it", () => {
    expect(resolveTimerConfig("timer", "333").holdMs).toBe(DEFAULT_HOLD_MS);
    expect(clampHoldMs(-5)).toBe(0);
    expect(clampHoldMs(5_000)).toBe(1_000);
  });

  it("Timer: 15 s inspection for every event by default, BLD included", () => {
    for (const id of ["333", "333bf", "444bf", "555bf", "333mbf", "fto"]) {
      expect(resolveTimerConfig("timer", id).inspection, id).toEqual(WCA_INSPECTION);
    }
    expect(resolveTimerConfig("timer", "333mbf").timeLimit).toBeUndefined();
  });

  it("Timer: inspection toggle off means no inspection", () => {
    expect(resolveTimerConfig("timer", "333", { inspectionEnabled: false }).inspection).toBeNull();
  });

  it("Timer: WCA event rules remove BLD inspection, globally or per event", () => {
    const global = { wcaEventRules: { enabled: true, overrides: {} } };
    expect(resolveTimerConfig("timer", "333bf", global).inspection).toBeNull();
    expect(resolveTimerConfig("timer", "333", global).inspection).toEqual(WCA_INSPECTION);

    const perEvent = { wcaEventRules: { enabled: false, overrides: { "444bf": true } } };
    expect(resolveTimerConfig("timer", "444bf", perEvent).inspection).toBeNull();
    expect(resolveTimerConfig("timer", "333bf", perEvent).inspection).toEqual(WCA_INSPECTION);

    const optOut = { wcaEventRules: { enabled: true, overrides: { "333bf": false } } };
    expect(resolveTimerConfig("timer", "333bf", optOut).inspection).toEqual(WCA_INSPECTION);
    // legacy ids resolve to the same rules
    expect(wcaEventRulesActive("timer", "444bld", perEvent)).toBe(true);
  });

  it("Timer: WCA event rules add the Multi-Blind time limit", () => {
    const config = resolveTimerConfig("timer", "333mbf", {
      wcaEventRules: { enabled: true, overrides: {} },
      mbldCubes: 3,
    });
    expect(config.timeLimit).toEqual({ ms: 1_800_000 });
  });

  it("Rooms: WCA event rules always apply and ignore user settings", () => {
    const settings = {
      inspectionEnabled: false,
      wcaEventRules: { enabled: false, overrides: { "333bf": false as const } },
    };
    expect(resolveTimerConfig("room", "333", settings).inspection).toEqual(WCA_INSPECTION);
    expect(resolveTimerConfig("room", "333bf", settings).inspection).toBeNull();
  });

  it("Competitions: WCA event rules by default, switchable", () => {
    expect(resolveTimerConfig("competition", "333bf").inspection).toBeNull();
    expect(resolveTimerConfig("competition", "333bf", { competitionWcaRules: false }).inspection).toEqual(
      WCA_INSPECTION,
    );
    expect(resolveTimerConfig("competition", "333", { inspectionEnabled: false }).inspection).toEqual(
      WCA_INSPECTION,
    );
  });

  it("Trainer: countdown without penalties", () => {
    expect(resolveTimerConfig("trainer", "333").inspection).toEqual({ policy: "autostart", limitMs: 15_000 });
  });
});

describe("consistency across Timer, Competitions and Challenge Rooms", () => {
  // The same attempt: inspect 15.5 s (+2), solve 12.34 s, judge adds +2.
  const script = [press(0), release(100), press(15_000), release(15_600), press(27_940)];

  it.each<[TimerModule, Record<string, unknown>]>([
    ["timer", {}],
    ["competition", {}],
    ["room", {}],
  ])("%s gives the same result and final time", (module, settings) => {
    const config = resolveTimerConfig(module, "333", settings);
    const result = run(config, script).result!;
    expect(result).toMatchObject({ rawMs: 12_340, inspectionPenalty: "+2" });
    expect(computeFinalTime(result.rawMs, "none", result.inspectionPenalty)).toBe(14_340);
    expect(computeFinalTime(result.rawMs, "+2", result.inspectionPenalty)).toBe(16_340);
  });

  it("with the same effective rules, BLD matches across modules", () => {
    const timer = resolveTimerConfig("timer", "333bf", { wcaEventRules: { enabled: true, overrides: {} } });
    expect(timer).toEqual(resolveTimerConfig("room", "333bf"));
    expect(timer).toEqual(resolveTimerConfig("competition", "333bf"));
  });

  it("the trainer records the raw time only", () => {
    const config = resolveTimerConfig("trainer", "333");
    const result = run(config, script).result!;
    expect(result.inspectionPenalty).toBe("none");
  });
});

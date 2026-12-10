/**
 * The event registry: the single source of truth for every event CubeDev
 * knows about. Timer, Competitions, Challenge Rooms, stats and the Convex
 * backend all read event metadata from here.
 *
 * Pure data and functions only (no React, no DOM, no cubing.js import) so
 * Convex functions and node tests can import it.
 *
 * Adding an event is one entry in EVENTS (plus an SVG in public/cube-icons).
 */

/** Puzzle ids understood by cubing.js's TwistyPlayer and kpuzzle loaders. */
export type PuzzleID =
  | "2x2x2"
  | "3x3x3"
  | "4x4x4"
  | "5x5x5"
  | "6x6x6"
  | "7x7x7"
  | "clock"
  | "megaminx"
  | "pyraminx"
  | "skewb"
  | "square1"
  | "fto";

export type EventId =
  | "333"
  | "222"
  | "444"
  | "555"
  | "666"
  | "777"
  | "333oh"
  | "pyram"
  | "minx"
  | "skewb"
  | "clock"
  | "sq1"
  | "333bf"
  | "444bf"
  | "555bf"
  | "333mbf"
  | "333fm"
  | "fto";

/** WCA round formats (Regulations 9f6-9f11). */
export type EventFormat = "ao5" | "mo3" | "bo3" | "bo1";

export interface CubingEvent {
  id: EventId;
  /** Short display name, e.g. "4x4 BLD". */
  name: string;
  /** Full WCA-style name, e.g. "4x4x4 Blindfolded". */
  longName: string;
  /** Other ids that mean this event: legacy CubeDev ids, csTimer ids. */
  aliases?: readonly string[];
  /** Event id passed to cubing.js `randomScrambleForEvent`. */
  cubingEventId: string;
  /** TwistyPlayer puzzle used for the scramble preview. */
  puzzleId: PuzzleID;
  /** Icon path under /public. The only place icon files are mapped. */
  icon: string;
  /**
   * Event-specific WCA rules. These apply only when "WCA event rules" are
   * active (always in Challenge Rooms, by default in Competitions, opt-in in
   * the Timer); otherwise every event gets the standard 15s inspection.
   */
  wcaRules: {
    /** False for blindfolded events: no inspection (Regulation B1a). */
    inspection: boolean;
    /** Multi-Blind time limit from the cube count (Regulation H1b). */
    timeLimit?: "mbld";
  };
  /** How an attempt is scored. */
  result: "time" | "multi" | "moves";
  defaultFormat: EventFormat;
  /**
   * Official WCA status over time, as ISO dates. Status is computed from the
   * date, so changing a date here is the only edit needed when WCA adds or
   * retires an event.
   */
  lifecycle?: { officialFrom?: string; retiredOn?: string };
}

const icon = (file: string) => `/cube-icons/${file}.svg`;

export const EVENTS: readonly CubingEvent[] = [
  {
    id: "333",
    name: "3x3",
    longName: "3x3x3 Cube",
    cubingEventId: "333",
    puzzleId: "3x3x3",
    icon: icon("333"),
    wcaRules: { inspection: true },
    result: "time",
    defaultFormat: "ao5",
  },
  {
    id: "222",
    name: "2x2",
    longName: "2x2x2 Cube",
    cubingEventId: "222",
    puzzleId: "2x2x2",
    icon: icon("222"),
    wcaRules: { inspection: true },
    result: "time",
    defaultFormat: "ao5",
  },
  {
    id: "444",
    name: "4x4",
    longName: "4x4x4 Cube",
    cubingEventId: "444",
    puzzleId: "4x4x4",
    icon: icon("444"),
    wcaRules: { inspection: true },
    result: "time",
    defaultFormat: "ao5",
  },
  {
    id: "555",
    name: "5x5",
    longName: "5x5x5 Cube",
    cubingEventId: "555",
    puzzleId: "5x5x5",
    icon: icon("555"),
    wcaRules: { inspection: true },
    result: "time",
    defaultFormat: "ao5",
  },
  {
    id: "666",
    name: "6x6",
    longName: "6x6x6 Cube",
    cubingEventId: "666",
    puzzleId: "6x6x6",
    icon: icon("666"),
    wcaRules: { inspection: true },
    result: "time",
    defaultFormat: "mo3",
  },
  {
    id: "777",
    name: "7x7",
    longName: "7x7x7 Cube",
    cubingEventId: "777",
    puzzleId: "7x7x7",
    icon: icon("777"),
    wcaRules: { inspection: true },
    result: "time",
    defaultFormat: "mo3",
  },
  {
    id: "333oh",
    name: "3x3 OH",
    longName: "3x3x3 One-Handed",
    cubingEventId: "333oh",
    puzzleId: "3x3x3",
    icon: icon("333oh"),
    wcaRules: { inspection: true },
    result: "time",
    defaultFormat: "ao5",
  },
  {
    id: "pyram",
    name: "Pyraminx",
    longName: "Pyraminx",
    cubingEventId: "pyram",
    puzzleId: "pyraminx",
    icon: icon("pyram"),
    wcaRules: { inspection: true },
    result: "time",
    defaultFormat: "ao5",
  },
  {
    id: "minx",
    name: "Megaminx",
    longName: "Megaminx",
    cubingEventId: "minx",
    puzzleId: "megaminx",
    icon: icon("minx"),
    wcaRules: { inspection: true },
    result: "time",
    defaultFormat: "ao5",
  },
  {
    id: "skewb",
    name: "Skewb",
    longName: "Skewb",
    cubingEventId: "skewb",
    puzzleId: "skewb",
    icon: icon("skewb"),
    wcaRules: { inspection: true },
    result: "time",
    defaultFormat: "ao5",
  },
  {
    id: "clock",
    name: "Clock",
    longName: "Clock",
    cubingEventId: "clock",
    puzzleId: "clock",
    icon: icon("clock"),
    wcaRules: { inspection: true },
    result: "time",
    defaultFormat: "ao5",
  },
  {
    id: "sq1",
    name: "Square-1",
    longName: "Square-1",
    aliases: ["sqrs"],
    cubingEventId: "sq1",
    puzzleId: "square1",
    icon: icon("sq1"),
    wcaRules: { inspection: true },
    result: "time",
    defaultFormat: "ao5",
  },
  {
    id: "333bf",
    name: "3x3 BLD",
    longName: "3x3x3 Blindfolded",
    aliases: ["333bld"],
    cubingEventId: "333bf",
    puzzleId: "3x3x3",
    icon: icon("333bf"),
    wcaRules: { inspection: false },
    result: "time",
    defaultFormat: "bo3",
  },
  {
    id: "444bf",
    name: "4x4 BLD",
    longName: "4x4x4 Blindfolded",
    aliases: ["444bld"],
    cubingEventId: "444bf",
    puzzleId: "4x4x4",
    icon: icon("444bf"),
    wcaRules: { inspection: false },
    result: "time",
    defaultFormat: "bo3",
  },
  {
    id: "555bf",
    name: "5x5 BLD",
    longName: "5x5x5 Blindfolded",
    aliases: ["555bld"],
    cubingEventId: "555bf",
    puzzleId: "5x5x5",
    icon: icon("555bf"),
    wcaRules: { inspection: false },
    result: "time",
    defaultFormat: "bo3",
  },
  {
    id: "333mbf",
    name: "3x3 MBLD",
    longName: "3x3x3 Multi-Blind",
    aliases: ["333mbld"],
    cubingEventId: "333mbf",
    puzzleId: "3x3x3",
    icon: icon("333mbf"),
    wcaRules: { inspection: false, timeLimit: "mbld" },
    result: "multi",
    defaultFormat: "bo1",
  },
  {
    id: "333fm",
    name: "3x3 FM",
    longName: "3x3x3 Fewest Moves",
    cubingEventId: "333fm",
    puzzleId: "3x3x3",
    icon: icon("333fm"),
    wcaRules: { inspection: true },
    result: "moves",
    defaultFormat: "mo3",
  },
  {
    id: "fto",
    name: "FTO",
    longName: "Face-Turning Octahedron",
    cubingEventId: "fto",
    puzzleId: "fto",
    icon: icon("fto"),
    wcaRules: { inspection: true },
    result: "time",
    defaultFormat: "ao5",
    // Official WCA event from 2 January 2027.
    lifecycle: { officialFrom: "2027-01-02" },
  },
];

/** Every event in display order. */
export const EVENT_IDS: readonly EventId[] = EVENTS.map((e) => e.id);

/** Multi-Blind cube count bounds. WCA requires at least 2 (H1a). */
export const MBLD_LIMITS = { min: 2, max: 100 } as const;

/** A valid Multi-Blind cube count: a whole number within MBLD_LIMITS. */
export function clampMbldCubes(count: number): number {
  if (!Number.isFinite(count)) return MBLD_LIMITS.min;
  return Math.min(MBLD_LIMITS.max, Math.max(MBLD_LIMITS.min, Math.floor(count)));
}

const byId = new Map<string, CubingEvent>();
for (const event of EVENTS) {
  byId.set(event.id, event);
  for (const alias of event.aliases ?? []) byId.set(alias, event);
}

/**
 * Canonical id for any known id or alias (e.g. legacy "444bld" → "444bf").
 * Unknown ids are returned unchanged so foreign data (e.g. csTimer "333ft")
 * survives a round trip.
 */
export function normalizeEventId(id: string): string {
  return byId.get(id)?.id ?? id;
}

/** The event for an id or alias, or undefined if unknown. */
export function getEvent(id: string): CubingEvent | undefined {
  return byId.get(id);
}

/** Like getEvent, but falls back to 3x3 for an unknown id. */
export function getEventOrDefault(id: string): CubingEvent {
  return byId.get(id) ?? EVENTS[0];
}

export function isEventId(id: string): id is EventId {
  return byId.get(id)?.id === id;
}

/** Display name; unknown ids are shown as-is. */
export function getEventName(
  id: string,
  style: "short" | "long" = "short",
): string {
  const event = byId.get(id);
  if (!event) return id;
  return style === "long" ? event.longName : event.name;
}

/** Whether the event is an official WCA event on the given date. */
export function isOfficialEvent(
  event: CubingEvent,
  date: Date = new Date(),
): boolean {
  const { officialFrom, retiredOn } = event.lifecycle ?? {};
  const day = date.toISOString().slice(0, 10);
  if (officialFrom && day < officialFrom) return false;
  if (retiredOn && day >= retiredOn) return false;
  return true;
}

/** Official WCA events on a date (competition simulations, WCA tools). */
export function officialEvents(date: Date = new Date()): CubingEvent[] {
  return EVENTS.filter((event) => isOfficialEvent(event, date));
}

/** Events split into official and unofficial groups for selectors. */
export function groupEventsByStatus(date: Date = new Date()): {
  official: CubingEvent[];
  unofficial: CubingEvent[];
} {
  const official: CubingEvent[] = [];
  const unofficial: CubingEvent[] = [];
  for (const event of EVENTS) {
    (isOfficialEvent(event, date) ? official : unofficial).push(event);
  }
  return { official, unofficial };
}

/** Whether an event's attempts produce multiple scrambles (Multi-Blind). */
export function isMultiScrambleEvent(id: string): boolean {
  return byId.get(id)?.result === "multi";
}

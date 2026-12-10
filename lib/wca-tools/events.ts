import { getEventName, officialEvents } from "@/lib/cubing/events";
import type { CubingEvent } from "@/lib/cubing/events";
import type { RankType } from "./types";

/**
 * Event sets for the WCA tools. Derived from the event registry, so an event
 * joins Kinch and Sum of Ranks automatically on the day it becomes official
 * (e.g. FTO on 2027-01-02) and leaves the day it is retired.
 */
export function toolEvents(date: Date = new Date()): CubingEvent[] {
  return officialEvents(date);
}

export function toolEventIds(date: Date = new Date()): string[] {
  return toolEvents(date).map((e) => e.id);
}

/**
 * How Kinch scores an event (KinchRanks, kinch2002; cubingapp kinch.ts):
 *  - "average": average only.
 *  - "best-of": the better of the single and average scores.
 *  - "multi": Multi-Blind points plus the proportion of the hour left.
 */
export type KinchMode = "average" | "best-of" | "multi";

const BEST_OF = new Set(["333bf", "444bf", "555bf", "333fm"]);

export function kinchMode(eventId: string): KinchMode {
  if (eventId === "333mbf") return "multi";
  if (BEST_OF.has(eventId)) return "best-of";
  return "average";
}

/** Whether the WCA ranks an event by this result type. 333mbf has no average. */
export function hasRanking(eventId: string, type: RankType): boolean {
  return type === "single" || eventId !== "333mbf";
}

export function eventName(eventId: string): string {
  return getEventName(eventId, "short");
}

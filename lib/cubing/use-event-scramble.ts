"use client";

/**
 * Scramble state for one event, shared by every module that shows a live
 * scramble.
 *
 * - Changing event clears the old scramble in the same render (the scramble
 *   is tagged with the event it was made for), so a 3x3 scramble is never
 *   shown under 4x4 BLD.
 * - Results from a request that is no longer the latest are dropped, so a
 *   slow request for the previous event cannot overwrite the new one.
 * - Multi-Blind events get `cubes` scrambles, joined one per line. Changing
 *   the count resizes the set in place: fewer cubes drops the extras, more
 *   generates only the new ones, so the scrambles already on screen (and the
 *   cube being previewed) stay put instead of flashing back to a skeleton.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { clampMbldCubes, isMultiScrambleEvent } from "./events";
import {
  createLatestRequestGuard,
  generateScrambles,
  joinScrambles,
} from "./scramble";

interface ScrambleSlot {
  eventId: string;
  scrambles: string[];
}

export function useEventScramble(eventId: string, options: { cubes?: number } = {}) {
  const multi = isMultiScrambleEvent(eventId);
  const count = multi ? clampMbldCubes(options.cubes ?? 2) : 1;

  const [slot, setSlot] = useState<ScrambleSlot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const guardRef = useRef(createLatestRequestGuard());
  // The latest slot, for resizing from whatever is on screen right now.
  const slotRef = useRef<ScrambleSlot | null>(null);
  slotRef.current = slot;

  const regenerate = useCallback(async () => {
    const guard = guardRef.current;
    const token = guard.next();
    setIsGenerating(true);
    setError(null);
    try {
      const scrambles = await generateScrambles(eventId, count);
      if (!guard.isCurrent(token)) return;
      setSlot({ eventId, scrambles });
    } catch (e) {
      if (!guard.isCurrent(token)) return;
      console.error("Failed to generate scramble:", e);
      setError("Couldn't generate a scramble");
    } finally {
      if (guard.isCurrent(token)) setIsGenerating(false);
    }
  }, [eventId, count]);

  /** Grows or trims the current set to `count`, keeping the scrambles it has. */
  const resize = useCallback(async () => {
    const current = slotRef.current;
    if (!current || current.eventId !== eventId) return regenerate();

    const guard = guardRef.current;
    // Supersedes any growth still in flight, whichever way this goes.
    const token = guard.next();
    if (current.scrambles.length >= count) {
      setSlot({ eventId, scrambles: current.scrambles.slice(0, count) });
      setIsGenerating(false);
      return;
    }

    setIsGenerating(true);
    setError(null);
    try {
      const extra = await generateScrambles(
        eventId,
        count - current.scrambles.length,
      );
      if (!guard.isCurrent(token)) return;
      setSlot({ eventId, scrambles: [...current.scrambles, ...extra] });
    } catch (e) {
      if (!guard.isCurrent(token)) return;
      console.error("Failed to generate scramble:", e);
      setError("Couldn't generate a scramble");
    } finally {
      if (guard.isCurrent(token)) setIsGenerating(false);
    }
  }, [eventId, count, regenerate]);

  // A new event starts from nothing; a new cube count for the same event
  // resizes what is already there.
  const lastEventRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastEventRef.current === eventId) {
      void resize();
      return;
    }
    lastEventRef.current = eventId;
    setSlot(null);
    void regenerate();
  }, [eventId, regenerate, resize]);

  useEffect(() => {
    const guard = guardRef.current;
    return () => guard.cancel();
  }, []);

  // A scramble made for another event is never exposed. While a Multi-Blind
  // set grows, the cubes it already has stay visible; a trim applies at once.
  const scrambles =
    slot && slot.eventId === eventId && slot.scrambles.length > 0
      ? slot.scrambles.slice(0, count)
      : null;

  return {
    /** The scramble (one per line for Multi-Blind), or null while generating. */
    scramble: scrambles ? joinScrambles(scrambles) : null,
    scrambles,
    isMulti: multi,
    count,
    isGenerating:
      isGenerating || scrambles === null || scrambles.length !== count,
    error,
    regenerate,
  };
}

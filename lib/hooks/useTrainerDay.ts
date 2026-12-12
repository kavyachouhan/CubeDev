"use client";

import { useEffect, useState } from "react";
import { localDay, type TrainerDay } from "@/lib/algorithms/day";

/** The user's current calendar day; changes when midnight passes with the page open. */
export function useTrainerDay(): TrainerDay {
  const [day, setDay] = useState(() => localDay(new Date()));

  useEffect(() => {
    const sync = () => {
      const now = localDay(new Date());
      setDay((current) => (current.start === now.start ? current : now));
    };
    sync();
    const timer = window.setTimeout(sync, Math.max(1000, day.end - Date.now() + 1000));
    // Timers are suspended while a laptop sleeps.
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [day]);

  return day;
}

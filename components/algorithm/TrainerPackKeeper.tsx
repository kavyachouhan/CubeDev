"use client";

/**
 * Keeps this device's copy of the offline practice pack fresh while online
 * (convex/trainerViews.ts getOfflinePack; used by PracticeView offline).
 *
 * Trainer pages always refresh it. Elsewhere in Cube Lab it refreshes only
 * when a pack already exists: practice synced from another page must not
 * leave an old pack behind for the next offline session.
 */
import { useEffect, useRef, useState } from "react";
import { useConvexAuth, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useConnectivity, useOfflineSync } from "@/components/offline/OfflineSyncProvider";
import { useTrainerDay } from "@/lib/hooks/useTrainerDay";

export const TRAINER_PACK_KEY = "trainer-pack";

export function TrainerPackKeeper({ always = false }: { always?: boolean }) {
  const { online } = useConnectivity();
  const { isAuthenticated } = useConvexAuth();
  const day = useTrainerDay();
  const offline = useOfflineSync();
  const offlineRef = useRef(offline);
  offlineRef.current = offline;
  const [hasPack, setHasPack] = useState(false);

  useEffect(() => {
    if (always || !offline.ready) return;
    void offlineRef.current
      .readCache(TRAINER_PACK_KEY)
      .then((pack) => setHasPack(pack !== undefined));
  }, [always, offline.ready]);

  const pack = useQuery(
    api.trainerViews.getOfflinePack,
    online && isAuthenticated && (always || hasPack) ? { day } : "skip",
  );

  useEffect(() => {
    if (pack && offline.ready) void offlineRef.current.writeCache(TRAINER_PACK_KEY, pack);
  }, [pack, offline.ready]);

  return null;
}

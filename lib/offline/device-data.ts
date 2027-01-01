/**
 * Removing one account's data from this device (sign-out, account deletion),
 * so the next person on a shared device sees none of it.
 */
import { OfflineDb, deleteOfflineDb, isIndexedDbAvailable } from "./idb";

/** localStorage keys that hold a copy of this user's data. */
export function userDataKeys(keys: readonly string[], userId: string): string[] {
  return keys.filter(
    (key) =>
      key.startsWith(`cubelab-timer-cache-${userId}-`) ||
      key === `cubelab_stats_cache_${userId}` ||
      (key.startsWith("cubedev_coach_") && key.endsWith(`_${userId}`)),
  );
}

/**
 * Clears this user's cached data. `keepOutbox` keeps changes that haven't
 * synced (in the user's own database) so they upload the next time this
 * account signs in here.
 */
export async function clearUserDeviceData(
  userId: string,
  { keepOutbox }: { keepOutbox: boolean },
): Promise<void> {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
      .filter((key): key is string => key !== null);
    for (const key of userDataKeys(keys, userId)) localStorage.removeItem(key);
  } catch {
    // Storage blocked: nothing was cached either.
  }
  if (!keepOutbox) {
    await deleteOfflineDb(userId);
  } else if (isIndexedDbAvailable()) {
    const db = await OfflineDb.open(userId);
    try {
      await db.clearMeta();
    } finally {
      db.close();
    }
  }
}

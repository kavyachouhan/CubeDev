/**
 * What the sync indicator says, in words. Pure, so every situation is unit
 * tested; components/offline/SyncStatus.tsx draws it.
 */
import type { SyncState } from "./sync-engine";

export type SyncIcon = "offline" | "sign-in" | "syncing" | "paused" | "failed" | "synced";

export interface SyncView {
  /** Whether the header shows it at all: quiet when all is well. */
  visible: boolean;
  tone: "success" | "info" | "warning" | "danger";
  icon: SyncIcon;
  /** Two or three words for the header. */
  short: string;
  /** One sentence for screen readers and the sheet. */
  sentence: string;
}

export interface SyncSituation {
  /** Offline for certain, not just connecting (useIsOffline). */
  offline: boolean;
  /** The user has to sign in again (useSessionEnded). */
  sessionEnded: boolean;
  /** Changes can be stored on this device. */
  storageReady: boolean;
}

export function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

const ALL_SYNCED: SyncView = {
  visible: false,
  tone: "success",
  icon: "synced",
  short: "All synced",
  sentence: "Everything is synced to your account.",
};

export function describeSync(
  state: Pick<SyncState, "summary" | "status" | "connected">,
  { offline, sessionEnded, storageReady }: SyncSituation,
): SyncView {
  const { pending, failed } = state.summary;
  const changes = plural(pending, "change");
  const are = pending === 1 ? "is" : "are";

  if (offline) {
    return {
      visible: true,
      tone: "warning",
      icon: "offline",
      short: pending > 0 ? `Offline · ${pending}` : "Offline",
      sentence: !storageReady
        ? "You're offline, and this browser can't save changes on this device. They'll be possible again when you're back online."
        : pending > 0
          ? `You're offline. ${changes} ${are} saved on this device and will sync when you're back online.`
          : "You're offline. Anything you record is saved on this device and syncs when you're back online.",
    };
  }
  if (sessionEnded && pending > 0) {
    return {
      visible: true,
      tone: "warning",
      icon: "sign-in",
      short: "Sign in to sync",
      sentence: `You've been signed out. Sign in again to sync the ${changes} saved on this device.`,
    };
  }
  if (failed > 0 && (state.status === "synced" || !state.connected)) {
    return {
      visible: true,
      tone: "danger",
      icon: "failed",
      short: `${failed} not synced`,
      sentence: `${plural(failed, "change")} couldn't be synced. Open sync status to see why.`,
    };
  }
  // Still connecting, or signing back in after a drop: nothing to report yet.
  if (!state.connected || (state.status === "needs-auth" && !sessionEnded)) {
    return pending > 0
      ? { ...ALL_SYNCED, tone: "info", icon: "syncing", short: "Connecting", sentence: `Connecting to sync ${changes}…` }
      : ALL_SYNCED;
  }
  if (state.status === "syncing") {
    return {
      visible: true,
      tone: "info",
      icon: "syncing",
      short: pending > 0 ? `Syncing ${pending}` : "Syncing",
      sentence: `Syncing ${changes} to your account…`,
    };
  }
  if (state.status === "retrying") {
    return {
      visible: true,
      tone: "warning",
      icon: "paused",
      short: "Sync paused",
      sentence: `Couldn't reach CubeDev just now. We'll keep trying, and your ${changes} ${are} safe on this device.`,
    };
  }
  return ALL_SYNCED;
}

const OP_NAMES: Record<string, string> = {
  create: "New solve",
  update: "Edited solve",
  delete: "Deleted solve",
  "trainer.start": "New algorithm",
  "trainer.review": "Practice answer",
  "trainer.undo": "Undone answer",
  "trainer.session": "Practice summary",
};

/** What a change was, for the list of changes that couldn't sync. */
export function opName(kind: string): string {
  return OP_NAMES[kind] ?? "Change";
}

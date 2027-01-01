"use client";

/**
 * The app-wide sync indicator (Cube Lab header) and its details sheet.
 *
 * Quiet when everything is online and synced; otherwise it says, in words,
 * what is happening to the user's solves and what they can do about it.
 */
import { useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import {
  CloudAlert,
  CloudCheck,
  CloudOff,
  CloudUpload,
  Download,
  LogIn,
  RefreshCw,
} from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDeleteModal";
import { IconButton } from "@/components/ui/IconButton";
import { Modal } from "@/components/ui/Modal";
import { Spinner } from "@/components/ui/Spinner";
import { cx } from "@/lib/cx";
import { formatDistanceToNow } from "date-fns";
import { serializeSolve } from "@/lib/cubing/solve-io";
import { createToRecord } from "@/lib/offline/merge";
import { pendingCreates, type OutboxOp } from "@/lib/offline/outbox";
import { describeSync, opName, plural, type SyncIcon } from "@/lib/offline/describe-sync";
import { TRAINER_TOO_OLD_REASON } from "@/lib/offline/sync-rules";
import { wcaSignInHref } from "@/lib/wca-config";
import { useUser } from "@/components/UserProvider";
import {
  useIsOffline,
  useOfflineSync,
  useSessionEnded,
} from "./OfflineSyncProvider";

const ICONS: Record<SyncIcon, ReactNode> = {
  offline: <CloudOff aria-hidden />,
  "sign-in": <LogIn aria-hidden />,
  syncing: <Spinner size="xs" />,
  paused: <CloudUpload aria-hidden />,
  failed: <CloudAlert aria-hidden />,
  synced: <CloudCheck aria-hidden />,
};

/** The current situation in words (lib/offline/describe-sync.ts). */
function useSyncView() {
  const { state, ready } = useOfflineSync();
  const offline = useIsOffline();
  const sessionEnded = useSessionEnded();
  return describeSync(state, { offline, sessionEnded, storageReady: ready });
}

/** A download of solves that haven't synced, importable by the timer. */
function downloadUnsynced(ops: OutboxOp[]) {
  const solves = pendingCreates(ops).map(createToRecord);
  const exportData = {
    exportedAt: new Date().toISOString(),
    format: "cubedev-v2",
    sessions: [],
    solves: solves.map((solve) =>
      serializeSolve({
        id: solve.id,
        time: solve.time,
        timestamp: solve.timestamp.toISOString(),
        scramble: solve.scramble,
        penalty: solve.penalty,
        inspectionPenalty: solve.inspectionPenalty,
        mbld: solve.mbld,
        finalTime: solve.finalTime,
        event: solve.event,
        sessionId: solve.sessionId,
        notes: solve.notes,
        tags: solve.tags,
      }),
    ),
  };
  const blob = new Blob([JSON.stringify(exportData, null, 2)], {
    type: "text/plain;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `cubedev-unsynced-solves-${new Date().toISOString().split("T")[0]}.txt`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function SyncStatusSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const sync = useOfflineSync();
  const pathname = usePathname();
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const { state } = sync;
  const view = useSyncView();
  const offline = useIsOffline();
  const sessionEnded = useSessionEnded();
  const failedOps = state.ops.filter((op) => op.failed);
  // Practice that is too old stays too old: trying again can't help.
  const canRetry = failedOps.some((op) => op.failed?.reason !== TRAINER_TOO_OLD_REASON);
  const unsyncedSolves = pendingCreates(state.ops).length;

  const alertTone = view.tone === "danger" ? "error" : view.tone;

  return (
    <>
      <Modal open={open} onClose={onClose} size="md" mobile="sheet">
        <Modal.Header
          title="Sync status"
          description="Everything you do is saved on this device first, then synced to your account."
        />
        <Modal.Body>
          <div className="space-y-4">
            <Alert tone={alertTone} icon={ICONS[view.icon]} title={view.short}>
              {view.sentence}
            </Alert>

            <dl className="grid grid-cols-2 gap-3">
              <div className="rounded-(--radius-panel) border border-(--border) bg-(--surface-elevated) p-3">
                <dt className="type-overline">Waiting to sync</dt>
                <dd className="type-time text-lg text-(--text-primary)">{state.summary.pending}</dd>
              </div>
              <div className="rounded-(--radius-panel) border border-(--border) bg-(--surface-elevated) p-3">
                <dt className="type-overline">Couldn&apos;t sync</dt>
                <dd
                  className={cx(
                    "type-time text-lg",
                    state.summary.failed > 0 ? "text-(--error)" : "text-(--text-primary)",
                  )}
                >
                  {state.summary.failed}
                </dd>
              </div>
            </dl>

            <p className="type-caption">
              {state.lastSyncedAt
                ? `Last synced ${formatDistanceToNow(state.lastSyncedAt, { addSuffix: true })}.`
                : "Nothing has synced from this device yet."}
            </p>

            {failedOps.length > 0 && (
              <div className="space-y-2">
                <p className="type-label">Couldn&apos;t be synced</p>
                <ul className="space-y-1.5">
                  {failedOps.slice(0, 5).map((op) => (
                    <li
                      key={op.opId}
                      className="flex items-start gap-2 rounded-(--radius-control) border border-(--error)/25 bg-(--error)/10 px-3 py-2"
                    >
                      <CloudAlert className="w-4 h-4 mt-0.5 shrink-0 text-(--error)" aria-hidden />
                      <span className="type-body min-w-0">
                        {opName(op.kind)}
                        {": "}
                        {op.failed?.reason}
                      </span>
                    </li>
                  ))}
                </ul>
                {failedOps.length > 5 && (
                  <p className="type-caption">and {failedOps.length - 5} more</p>
                )}
                <div className="flex flex-col sm:flex-row gap-2">
                  {canRetry && (
                    <Button
                      variant="secondary"
                      size="sm"
                      iconLeft={<RefreshCw />}
                      disabled={offline}
                      onClick={() => void sync.retryFailed()}
                    >
                      Try again
                    </Button>
                  )}
                  <Button variant="danger" size="sm" onClick={() => setConfirmDiscard(true)}>
                    Discard
                  </Button>
                </div>
              </div>
            )}

            {unsyncedSolves > 0 && (
              <p className="type-caption">
                Clearing your browser data would delete anything that hasn&apos;t synced. Download a
                copy to be safe; the timer&apos;s Import can read it.
              </p>
            )}
          </div>
        </Modal.Body>
        <Modal.Footer
          start={
            unsyncedSolves > 0 ? (
              <Button
                variant="ghost"
                iconLeft={<Download />}
                onClick={() => downloadUnsynced(state.ops)}
              >
                Download unsynced
              </Button>
            ) : undefined
          }
        >
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {sessionEnded ? (
            <Button
              iconLeft={<LogIn />}
              onClick={() => {
                window.location.href = wcaSignInHref(pathname);
              }}
            >
              Sign in
            </Button>
          ) : (
            <Button
              iconLeft={<RefreshCw />}
              disabled={!state.connected || state.summary.pending === 0}
              onClick={sync.syncNow}
            >
              Sync now
            </Button>
          )}
        </Modal.Footer>
      </Modal>

      <ConfirmDialog
        isOpen={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        onConfirm={async () => {
          await sync.discardFailed();
          setConfirmDiscard(false);
        }}
        title="Discard changes that couldn't sync?"
        description={`${plural(failedOps.length, "change")} will be removed from this device and won't reach your account.`}
        confirmLabel="Discard"
        tone="danger"
      />
    </>
  );
}

/**
 * The header indicator. `full` shows words (expanded sidebar); `icon` is a
 * compact button for the collapsed rail and the mobile app bar.
 */
export function SyncStatusButton({ variant = "icon" }: { variant?: "full" | "icon" }) {
  const { state } = useOfflineSync();
  const { user } = useUser();
  const [open, setOpen] = useState(false);
  const view = useSyncView();
  // Without an account there is nothing to sync, online or off.
  if (!user || (!view.visible && !open)) return null;

  return (
    <>
      {variant === "full" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Sync status: ${view.sentence}`}
          className="rounded-(--radius-badge) focus-visible:outline-2 focus-visible:outline-(--primary)"
        >
          <Badge tone={view.tone} size="md" icon={ICONS[view.icon]}>
            {view.short}
          </Badge>
        </button>
      ) : (
        <span className="relative inline-flex">
          <IconButton
            aria-label={`Sync status: ${view.sentence}`}
            icon={ICONS[view.icon]}
            onClick={() => setOpen(true)}
            className={cx(
              view.tone === "danger" && "text-(--error)",
              view.tone === "warning" && "text-(--warning)",
              view.tone === "info" && "text-(--info)",
            )}
          />
          {state.summary.pending + state.summary.failed > 0 && (
            <span
              aria-hidden
              className="pointer-events-none absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-(--primary) text-(--on-primary) text-[0.625rem] font-semibold font-inter leading-4 text-center"
            >
              {Math.min(99, state.summary.pending + state.summary.failed)}
            </span>
          )}
        </span>
      )}
      <SyncStatusSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}

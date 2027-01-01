"use client";

import { CloudUpload, LogOut } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { CardIcon } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";

/**
 * Asked before signing out while changes on this device haven't synced:
 * keep them for this account's next sign-in here, or delete them (a shared
 * or borrowed device).
 */
export function SignOutDialog({
  open,
  unsynced,
  connected,
  onCancel,
  onKeep,
  onDelete,
}: {
  open: boolean;
  unsynced: number;
  connected: boolean;
  onCancel: () => void;
  onKeep: () => void;
  onDelete: () => void;
}) {
  const changes = `${unsynced} change${unsynced === 1 ? "" : "s"}`;
  return (
    <Modal open={open} onClose={onCancel} size="sm" mobile="sheet" role="alertdialog">
      <Modal.Header
        icon={
          <CardIcon tone="warning">
            <CloudUpload />
          </CardIcon>
        }
        title="Sign out before syncing?"
        description={`${changes} on this device ${unsynced === 1 ? "hasn't" : "haven't"} reached your account yet.`}
      />
      <Modal.Body>
        <div className="space-y-3 type-body">
          <p>
            <strong className="text-(--text-primary)">Keep them</strong> on this device and
            they&apos;ll sync the next time you sign in here.
          </p>
          <p>
            Using a shared or borrowed device? <strong className="text-(--text-primary)">Delete
            them</strong> instead. This can&apos;t be undone.
          </p>
          {connected && (
            <p className="type-caption">
              You&apos;re online, so if you wait a moment they may finish syncing.
            </p>
          )}
        </div>
      </Modal.Body>
      <Modal.Footer
        start={
          <Button variant="danger" onClick={onDelete}>
            Delete and sign out
          </Button>
        }
      >
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button iconLeft={<LogOut />} onClick={onKeep}>
          Keep and sign out
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

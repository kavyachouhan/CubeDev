"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { Ban, Copy, Pencil } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDeleteModal";
import { PageHeader } from "@/components/ui/PageHeader";
import { ProgressBar, ProgressLabel } from "@/components/ui/ProgressBar";
import { StatTile } from "@/components/ui/StatTile";
import { useToast } from "@/components/ui/Toast";
import { notificationErrorMessage } from "@/lib/notifications/error-message";
import { AUDIENCE_LABELS } from "@/lib/notifications/types";
import { formatDateTime } from "../feedback/shared";
import { BroadcastPreview } from "./BroadcastPreview";
import { broadcastHref, StatusBadge, type Broadcast } from "./shared";

const share = (part: number, whole: number) =>
  whole > 0 ? `${Math.round((part / whole) * 100)}%` : undefined;

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
      <dt className="type-caption shrink-0">{label}</dt>
      <dd className="type-body min-w-0 text-right wrap-break-word">{children}</dd>
    </div>
  );
}

/** A published broadcast: who it went to and how it did. Updates live. */
export function BroadcastResults({ broadcast }: { broadcast: Broadcast }) {
  const router = useRouter();
  const toast = useToast();
  const cancel = useMutation(api.adminBroadcasts.cancel);
  const unschedule = useMutation(api.adminBroadcasts.unschedule);
  const duplicate = useMutation(api.adminBroadcasts.duplicate);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const { _id: broadcastId, audience, counts, people, status } = broadcast;
  const started = status !== "scheduled" && counts.recipients > 0;
  const finished = counts.delivered + counts.failed;

  const run = async (task: () => Promise<unknown>, fallback: string) => {
    setBusy(true);
    try {
      await task();
    } catch (error) {
      toast.error(notificationErrorMessage(error, fallback));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-full p-4 sm:p-6 lg:p-8 space-y-4 md:space-y-6">
      <PageHeader
        back={{ href: "/admin/notifications", label: "All broadcasts" }}
        title={broadcast.title}
        eyebrow={<StatusBadge status={status} />}
        stretchActionsOnMobile
        actions={
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            {(status === "scheduled" || status === "sending") && (
              <Button
                variant="secondary"
                iconLeft={<Ban className="w-4 h-4" />}
                disabled={busy}
                onClick={() => setConfirming(true)}
              >
                Cancel broadcast
              </Button>
            )}
            {status === "scheduled" ? (
              <Button
                iconLeft={<Pencil className="w-4 h-4" />}
                loading={busy}
                onClick={() =>
                  void run(() => unschedule({ broadcastId }), "Couldn't reopen the broadcast")
                }
              >
                Edit
              </Button>
            ) : (
              <Button
                variant="secondary"
                iconLeft={<Copy className="w-4 h-4" />}
                loading={busy}
                onClick={() =>
                  void run(
                    async () =>
                      router.push(
                        broadcastHref(
                          await duplicate({ broadcastId, requestId: crypto.randomUUID() }),
                        ),
                      ),
                    "Couldn't copy the broadcast",
                  )
                }
              >
                Duplicate
              </Button>
            )}
          </div>
        }
      />

      {status === "cancelled" && (
        <Alert tone="warning">
          {started
            ? "Stopped partway. Only some people received it."
            : "Cancelled before it was sent."}
        </Alert>
      )}

      {started && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatTile mono={false} label="Recipients" value={counts.recipients.toLocaleString()} />
          <StatTile
            mono={false}
            label="Push delivered"
            value={counts.delivered.toLocaleString()}
            hint={counts.push > 0 ? `of ${counts.push.toLocaleString()}` : "No devices"}
          />
          <StatTile
            mono={false}
            label="Read"
            value={counts.read.toLocaleString()}
            hint={share(counts.read, counts.recipients)}
          />
          <StatTile
            mono={false}
            label="Opened"
            value={counts.clicked.toLocaleString()}
            hint={share(counts.clicked, counts.recipients)}
          />
        </div>
      )}

      <div className="grid gap-4 md:gap-6 lg:grid-cols-2 items-start">
        <Card variant="static">
          <CardHeader as="h2" title="Message" />
          <BroadcastPreview title={broadcast.title} body={broadcast.body} />
        </Card>

        <Card variant="static">
          <CardHeader as="h2" title="Details" />
          <dl className="divide-y divide-(--border)">
            <Detail label="Sent to">
              {audience.kind !== "people" ? (
                AUDIENCE_LABELS[audience.kind].label
              ) : people.length === 0 ? (
                "Deleted accounts"
              ) : (
                <span className="flex flex-wrap justify-end gap-1.5">
                  {people.map((person) => (
                    <Badge key={person.id} size="sm" title={person.wcaId}>
                      {person.name}
                    </Badge>
                  ))}
                </span>
              )}
            </Detail>
            <Detail label={status === "scheduled" ? "Scheduled for" : "Date"}>
              {formatDateTime(
                (status === "scheduled" ? broadcast.scheduledAt : broadcast.completedAt) ??
                  broadcast.updatedAt,
              )}
            </Detail>
            <Detail label="Opens">
              <span className="font-mono">{broadcast.url ?? "/cube-lab/timer"}</span>
            </Detail>
          </dl>
          {started && counts.push > 0 && finished < counts.push && (
            <div className="mt-4">
              <ProgressLabel value={`${finished} of ${counts.push}`}>Delivering</ProgressLabel>
              <ProgressBar
                size="sm"
                value={finished}
                max={counts.push}
                label={`${finished} of ${counts.push} deliveries finished`}
              />
            </div>
          )}
        </Card>
      </div>

      <ConfirmDialog
        isOpen={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          await run(() => cancel({ broadcastId }), "Couldn't cancel the broadcast");
          setConfirming(false);
        }}
        title="Cancel broadcast?"
        description="Anyone who hasn't received it yet won't get it."
        warning={null}
        confirmLabel="Cancel broadcast"
        cancelLabel="Keep it"
      />
    </div>
  );
}

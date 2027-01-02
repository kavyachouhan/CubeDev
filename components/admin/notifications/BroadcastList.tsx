"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import { Ban, Copy, Megaphone, MoreVertical, Pencil, Plus, Trash2 } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ButtonLink } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import ConfirmDeleteModal from "@/components/ui/ConfirmDeleteModal";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconButton } from "@/components/ui/IconButton";
import { Menu, type MenuItem } from "@/components/ui/Menu";
import { PaginationFooter } from "@/components/ui/Pagination";
import { SkeletonList } from "@/components/ui/Skeleton";
import { Table } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import { useConfirmDelete } from "@/components/ui/useConfirmDelete";
import { usePagination } from "@/components/ui/usePagination";
import { notificationErrorMessage } from "@/lib/notifications/error-message";
import { formatDateTime } from "../feedback/shared";
import {
  audienceLabel,
  broadcastHref,
  NEW_BROADCAST_HREF,
  StatusBadge,
  type Broadcast,
} from "./shared";

const PAGE_SIZE = 10;

type Target = { id: Id<"notificationBroadcasts">; title: string };

/** When it went out, is due, or was last touched. */
const relevantDate = (b: Broadcast) =>
  formatDateTime(
    b.status === "scheduled"
      ? (b.scheduledAt ?? b.updatedAt)
      : (b.completedAt ?? b.updatedAt),
  );

const wasSent = (b: Broadcast) => b.counts.recipients > 0;

/** The latest announcements with their state, reach and quick actions. */
export function BroadcastList() {
  const router = useRouter();
  const toast = useToast();
  const broadcasts = useQuery(api.adminBroadcasts.list);
  const duplicate = useMutation(api.adminBroadcasts.duplicate);
  const cancel = useMutation(api.adminBroadcasts.cancel);
  const remove = useMutation(api.adminBroadcasts.remove);
  const pager = usePagination({ total: broadcasts?.length ?? 0, pageSize: PAGE_SIZE });

  const deletion = useConfirmDelete<Target>(async (target) => {
    try {
      await remove({ broadcastId: target.id });
      toast.success("Broadcast deleted");
    } catch (error) {
      toast.error(notificationErrorMessage(error, "Couldn't delete the broadcast"));
    }
  });
  const stopping = useConfirmDelete<Target>(async (target) => {
    try {
      await cancel({ broadcastId: target.id });
      toast.success("Broadcast cancelled");
    } catch (error) {
      toast.error(notificationErrorMessage(error, "Couldn't cancel the broadcast"));
    }
  });

  const copy = async (broadcastId: Id<"notificationBroadcasts">) => {
    try {
      const id = await duplicate({ broadcastId, requestId: crypto.randomUUID() });
      router.push(broadcastHref(id));
    } catch (error) {
      toast.error(notificationErrorMessage(error, "Couldn't copy the broadcast"));
    }
  };

  if (broadcasts === undefined) return <SkeletonList rows={5} />;

  if (broadcasts.length === 0) {
    return (
      <Card variant="static">
        <EmptyState
          size="page"
          icon={<Megaphone />}
          title="No broadcasts yet"
          description="Share news and updates with everyone, a group, or specific people."
          action={
            <ButtonLink href={NEW_BROADCAST_HREF} iconLeft={<Plus className="w-4 h-4" />}>
              New broadcast
            </ButtonLink>
          }
        />
      </Card>
    );
  }

  const actionsFor = (broadcast: Broadcast) => {
    const { _id, title, status } = broadcast;
    const target = { id: _id, title };
    const items: MenuItem[] = [];
    if (status === "draft") {
      items.push({
        label: "Edit",
        icon: <Pencil />,
        onSelect: () => router.push(broadcastHref(_id)),
      });
    }
    items.push({ label: "Duplicate", icon: <Copy />, onSelect: () => void copy(_id) });
    if (status === "scheduled" || status === "sending") {
      items.push({
        label: "Cancel broadcast",
        icon: <Ban />,
        tone: "danger",
        onSelect: () => stopping.request(target),
      });
    }
    if ((status === "draft" || status === "cancelled") && !wasSent(broadcast)) {
      items.push({
        label: "Delete",
        icon: <Trash2 />,
        tone: "danger",
        onSelect: () => deletion.request(target),
      });
    }
    return (
      <Menu
        title={title}
        items={items}
        trigger={(props) => (
          <IconButton
            {...props}
            size="sm"
            aria-label={`More actions for ${title}`}
            icon={<MoreVertical />}
          />
        )}
      />
    );
  };

  const rows = pager.slice(broadcasts);

  return (
    <>
      <Card variant="static">
        <CardHeader as="h2" title="Broadcasts" />

        <Table.Scroll className="hidden md:block">
          <Table>
            <Table.Head>
              <tr>
                <Table.HeaderCell>Message</Table.HeaderCell>
                <Table.HeaderCell>Audience</Table.HeaderCell>
                <Table.HeaderCell>Status</Table.HeaderCell>
                <Table.HeaderCell>Date</Table.HeaderCell>
                <Table.HeaderCell align="right">Recipients</Table.HeaderCell>
                <Table.HeaderCell align="right">Opened</Table.HeaderCell>
                <Table.HeaderCell>
                  <span className="sr-only">Actions</span>
                </Table.HeaderCell>
              </tr>
            </Table.Head>
            <Table.Body>
              {rows.map((broadcast) => (
                <Table.Row key={broadcast._id}>
                  <Table.Cell className="max-w-72">
                    <Link
                      href={broadcastHref(broadcast._id)}
                      className="type-label block truncate hover:text-(--primary) transition-colors"
                    >
                      {broadcast.title}
                    </Link>
                    <p className="type-caption truncate">{broadcast.body}</p>
                  </Table.Cell>
                  <Table.Cell className="max-w-48 truncate">{audienceLabel(broadcast)}</Table.Cell>
                  <Table.Cell>
                    <StatusBadge status={broadcast.status} />
                  </Table.Cell>
                  <Table.Cell className="whitespace-nowrap">{relevantDate(broadcast)}</Table.Cell>
                  <Table.Cell align="right">
                    {wasSent(broadcast) ? broadcast.counts.recipients.toLocaleString() : "–"}
                  </Table.Cell>
                  <Table.Cell align="right">
                    {wasSent(broadcast) ? broadcast.counts.clicked.toLocaleString() : "–"}
                  </Table.Cell>
                  <Table.Cell align="right">{actionsFor(broadcast)}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
        </Table.Scroll>

        <ul className="md:hidden divide-y divide-(--border)">
          {rows.map((broadcast) => (
            <li key={broadcast._id} className="flex items-start gap-2 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  <Link
                    href={broadcastHref(broadcast._id)}
                    className="type-label truncate hover:text-(--primary) transition-colors"
                  >
                    {broadcast.title}
                  </Link>
                  <StatusBadge status={broadcast.status} />
                </div>
                <p className="type-caption truncate mt-0.5">{broadcast.body}</p>
                <p className="type-caption mt-1">
                  {audienceLabel(broadcast)} · {relevantDate(broadcast)}
                </p>
                {wasSent(broadcast) && (
                  <p className="type-caption">
                    {broadcast.counts.recipients.toLocaleString()} received ·{" "}
                    {broadcast.counts.clicked.toLocaleString()} opened
                  </p>
                )}
              </div>
              {actionsFor(broadcast)}
            </li>
          ))}
        </ul>

        {broadcasts.length > PAGE_SIZE && (
          <PaginationFooter
            {...pager.footerProps}
            total={broadcasts.length}
            itemLabel="broadcasts"
          />
        )}
      </Card>

      <ConfirmDeleteModal
        isOpen={deletion.isOpen}
        onClose={deletion.cancel}
        onConfirm={deletion.confirm}
        isDeleting={deletion.isDeleting}
        title="Delete broadcast?"
        description="Nobody has received it."
        itemName={deletion.target?.title}
        confirmLabel="Delete broadcast"
      />
      <ConfirmDeleteModal
        isOpen={stopping.isOpen}
        onClose={stopping.cancel}
        onConfirm={stopping.confirm}
        isDeleting={stopping.isDeleting}
        title="Cancel broadcast?"
        description="Anyone who hasn't received it yet won't get it."
        itemName={stopping.target?.title}
        warning={null}
        confirmLabel="Cancel broadcast"
        cancelLabel="Keep it"
      />
    </>
  );
}

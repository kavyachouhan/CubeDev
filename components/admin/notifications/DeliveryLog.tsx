"use client";

import { useEffect, useState } from "react";
import { useQuery } from "convex/react";
import { Download, Inbox } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { SearchInput } from "@/components/ui/Field";
import { SelectMenu } from "@/components/ui/Menu";
import { PaginationFooter } from "@/components/ui/Pagination";
import { SkeletonList } from "@/components/ui/Skeleton";
import { Table } from "@/components/ui/Table";
import { usePagination } from "@/components/ui/usePagination";
import { csvCell, downloadFile } from "@/lib/feedback/export";
import { KIND_LABELS, kindLabel, type NotificationKind } from "@/lib/notifications/types";
import { formatDateTime } from "../feedback/shared";

const PAGE_SIZE = 10;
const MAX_ROWS = 200;
const SEARCH_DELAY_MS = 300;
const ALL = "all";

type StatusFilter = typeof ALL | "sent" | "clicked" | "failed";
type KindFilter = typeof ALL | NotificationKind;

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  sent: { label: "Delivered", tone: "success" },
  clicked: { label: "Opened", tone: "primary" },
  failed: { label: "Failed", tone: "danger" },
  pending: { label: "Pending", tone: "warning" },
};

function LogStatus({ status }: { status: string }) {
  const { label, tone } = STATUS[status] ?? { label: status, tone: "neutral" as const };
  return (
    <Badge size="sm" tone={tone}>
      {label}
    </Badge>
  );
}

/** Every recent push, searchable and exportable. */
export function DeliveryLog() {
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>(ALL);
  const [kind, setKind] = useState<KindFilter>(ALL);
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(text.trim()), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [text]);

  const logs = useQuery(api.adminNotifications.getNotificationLogs, {
    limit: MAX_ROWS,
    status: status === ALL ? undefined : status,
    type: kind === ALL ? undefined : kind,
    searchQuery: search || undefined,
  });
  const pager = usePagination({
    total: logs?.length ?? 0,
    pageSize: PAGE_SIZE,
    resetKeys: [search, status, kind],
  });
  const filtered = search !== "" || status !== ALL || kind !== ALL;

  const exportCsv = () => {
    if (!logs) return;
    const rows = logs.map((log) => [
      new Date(log.sentAt).toISOString(),
      STATUS[log.status]?.label ?? log.status,
      kindLabel(log.type),
      log.title,
      log.body,
      log.error ?? "",
    ]);
    const lines = [["Date", "Status", "Type", "Title", "Message", "Error"], ...rows];
    downloadFile(
      lines.map((line) => line.map(csvCell).join(",")).join("\r\n"),
      `notifications-${new Date().toISOString().slice(0, 10)}.csv`,
      "text/csv;charset=utf-8",
    );
  };

  const visible = pager.slice(logs ?? []);

  return (
    <Card variant="static">
      <CardHeader
        as="h2"
        title="Delivery log"
        actions={
          <Button
            size="sm"
            variant="secondary"
            iconLeft={<Download className="w-4 h-4" />}
            disabled={!logs?.length}
            onClick={exportCsv}
          >
            Export
          </Button>
        }
      />
      <div className="grid grid-cols-2 gap-3 mb-4 md:grid-cols-[minmax(0,1fr)_11rem_13rem]">
        <SearchInput
          className="col-span-2 md:col-span-1"
          value={text}
          onChange={setText}
          placeholder="Search notifications"
          aria-label="Search notifications"
        />
        <SelectMenu<StatusFilter>
          label="Status"
          value={status}
          onChange={setStatus}
          options={[
            { value: ALL, label: "All statuses" },
            { value: "sent", label: "Delivered" },
            { value: "clicked", label: "Opened" },
            { value: "failed", label: "Failed" },
          ]}
        />
        <SelectMenu<KindFilter>
          label="Type"
          value={kind}
          onChange={setKind}
          options={[
            { value: ALL, label: "All types" },
            ...(Object.keys(KIND_LABELS) as NotificationKind[]).map((value) => ({
              value,
              label: KIND_LABELS[value],
            })),
          ]}
        />
      </div>

      {logs === undefined ? (
        <SkeletonList rows={5} />
      ) : logs.length === 0 ? (
        <EmptyState
          icon={<Inbox />}
          title={filtered ? "No matches" : "Nothing sent yet"}
          description={filtered ? "Try a different search or filter." : undefined}
        />
      ) : (
        <>
          <Table.Scroll className="hidden md:block">
            <Table>
              <Table.Head>
                <tr>
                  <Table.HeaderCell>Notification</Table.HeaderCell>
                  <Table.HeaderCell>Type</Table.HeaderCell>
                  <Table.HeaderCell>Status</Table.HeaderCell>
                  <Table.HeaderCell align="right">Date</Table.HeaderCell>
                </tr>
              </Table.Head>
              <Table.Body>
                {visible.map((log) => (
                  <Table.Row key={log._id}>
                    <Table.Cell className="max-w-96">
                      <p className="type-label truncate">{log.title}</p>
                      <p className="type-caption truncate">{log.body}</p>
                      {log.error && (
                        <p className="type-caption truncate text-(--error)!">{log.error}</p>
                      )}
                    </Table.Cell>
                    <Table.Cell className="whitespace-nowrap">{kindLabel(log.type)}</Table.Cell>
                    <Table.Cell>
                      <LogStatus status={log.status} />
                    </Table.Cell>
                    <Table.Cell align="right" className="whitespace-nowrap">
                      {formatDateTime(log.sentAt)}
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
          </Table.Scroll>

          <ul className="md:hidden divide-y divide-(--border)">
            {visible.map((log) => (
              <li key={log._id} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-start justify-between gap-3">
                  <p className="type-label min-w-0 truncate">{log.title}</p>
                  <LogStatus status={log.status} />
                </div>
                <p className="type-caption line-clamp-2 mt-0.5">{log.body}</p>
                {log.error && <p className="type-caption text-(--error)! mt-0.5">{log.error}</p>}
                <p className="type-caption mt-1">
                  {kindLabel(log.type)} · {formatDateTime(log.sentAt)}
                </p>
              </li>
            ))}
          </ul>

          <PaginationFooter
            {...pager.footerProps}
            total={logs.length}
            itemLabel={logs.length === 1 ? "notification" : "notifications"}
          />
        </>
      )}
    </Card>
  );
}

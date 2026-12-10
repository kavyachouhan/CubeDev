import { EventIcon } from "@/components/ui";
import { eventName } from "@/lib/wca-tools/events";

/** Event icon and short name for table rows. */
export function EventCell({ eventId }: { eventId: string }) {
  return (
    <span className="flex items-center gap-2 min-w-0">
      <EventIcon eventId={eventId} size="sm" alt="" />
      <span className="font-medium text-(--text-primary) truncate">{eventName(eventId)}</span>
    </span>
  );
}

/** The parts of an event title for the mobile list: icon and name. */
export const eventIcon = (eventId: string) => <EventIcon eventId={eventId} size="md" alt="" />;
export const eventTitle = (eventId: string) => (
  <span className="block type-label text-(--text-primary) truncate">{eventName(eventId)}</span>
);

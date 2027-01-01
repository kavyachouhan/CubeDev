"use client";

import { useAccountQuery } from "@/lib/hooks/useAccountQuery";
import { api } from "@/convex/_generated/api";
import { useUser } from "@/components/UserProvider";
import { ArrowRight, ExternalLink, Trophy, Users } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { RankBadge } from "@/components/ui/RankBadge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { EventIcon } from "@/components/ui/EventIcon";
import { Modal } from "@/components/ui/Modal";
import { SkeletonList } from "@/components/ui/Skeleton";
import { formatRoomTime as formatTime } from "./roomResults";
import { getEventName } from "@/lib/cubing/events";



function formatTimeAgo(timestamp: number): string {
  const now = Date.now();
  const diff = now - timestamp;

  const hours = Math.floor(diff / (1000 * 60 * 60));
  const days = Math.floor(hours / 24);

  if (days > 0) {
    return `${days}d ago`;
  } else if (hours > 0) {
    return `${hours}h ago`;
  } else {
    const minutes = Math.floor(diff / (1000 * 60));
    return `${minutes}m ago`;
  }
}

function isRoomExpiredAndIncomplete(room: any, participation: any): boolean {
  const isExpired = Date.now() > room.expiresAt || room.status === "expired";
  const hasIncompleteParticipation =
    !participation.isCompleted || participation.solvesCompleted === 0;
  return isExpired && hasIncompleteParticipation;
}

interface RecentRoomsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function RecentRoomsModal({
  isOpen,
  onClose,
}: RecentRoomsModalProps) {
  const { user } = useUser();
  const recentRooms = useAccountQuery(
    api.challengeRooms.getUserRecentRooms,
    user?.convexId ? { userId: user.convexId } : "skip"
  );

  return (
    <Modal open={isOpen} onClose={onClose} size="md" mobile="sheet">
      <Modal.Header title="Recent Challenge Rooms" />
      <Modal.Body>
        {!user ? (
          <EmptyState
            icon={<Users />}
            title="Sign in to view your recent rooms"
          />
        ) : recentRooms === undefined ? (
          <SkeletonList rows={5} withAvatar />
        ) : !recentRooms || recentRooms.length === 0 ? (
          <EmptyState
            icon={<Trophy />}
            title="No challenge rooms yet"
            action={
              <Button variant="secondary" onClick={onClose} iconRight={<ArrowRight className="w-4 h-4" />}>
                Create or join your first room
              </Button>
            }
          />
        ) : (
          <ul className="space-y-2">
            {recentRooms.map(({ participation, room }) => {
              if (!room) return null;

              const event = { name: getEventName(room.event) };

              return (
                <Card
                  as="li"
                  key={participation._id}
                  variant="nested"
                  className="hover:border-(--primary) transition-colors group"
                >
                  <div className="flex items-start gap-3">
                    <EventIcon
                      eventId={room.event}
                      alt={event.name}
                      className="mt-0.5"
                    />
                    <div className="flex flex-col gap-2 min-w-0 flex-1 sm:flex-row sm:items-center sm:gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1">
                          <h4 className="type-label min-w-0 truncate">{room.name}</h4>
                          <Badge tone="primary" size="sm">{room.format.toUpperCase()}</Badge>
                        </div>
                        <div className="flex items-center gap-2 type-caption flex-wrap">
                          <span>{event.name}</span>
                          <span aria-hidden>·</span>
                          <span>{formatTimeAgo(participation.joinedAt)}</span>
                          {participation.isCompleted ? (
                            <>
                              <span aria-hidden>·</span>
                              <span className="text-(--success) font-medium">Completed</span>
                            </>
                          ) : isRoomExpiredAndIncomplete(room, participation) ? (
                            <>
                              <span aria-hidden>·</span>
                              <span className="text-(--error) font-medium">Incomplete</span>
                            </>
                          ) : null}
                        </div>
                      </div>

                    <div className="flex items-center gap-3 justify-between sm:justify-end sm:shrink-0">
                      <div className="text-left sm:text-right flex items-center gap-2 sm:flex-col sm:items-end sm:gap-1">
                        {isRoomExpiredAndIncomplete(room, participation) ? (
                          <span className="text-(--error) text-sm font-medium">Incomplete</span>
                        ) : participation.average ? (
                          <span className="type-time font-semibold text-(--text-primary)">
                            {formatTime(participation.average)}
                          </span>
                        ) : participation.isCompleted ? (
                          <span className="type-caption">DNF</span>
                        ) : (
                          <span className="type-caption">
                            {participation.solvesCompleted}/{participation.totalSolves}
                          </span>
                        )}
                        {!isRoomExpiredAndIncomplete(room, participation) &&
                          participation.finalRank != null && (
                            <span className="inline-flex items-center gap-1.5 sm:justify-end">
                              <RankBadge rank={participation.finalRank} size="sm" />
                              {participation.finalRank === 1 && (
                                <span className="type-caption font-medium">
                                  Winner
                                </span>
                              )}
                            </span>
                          )}
                      </div>

                      <Link
                        href={`/cube-lab/challenges/room/${room.roomId}`}
                        aria-label={`Open ${room.name}`}
                        className="icon-btn w-9 h-9 shrink-0 text-(--text-muted) group-hover:text-(--primary) transition-colors"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </Link>
                    </div>
                    </div>
                  </div>
                </Card>
              );
            })}
          </ul>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
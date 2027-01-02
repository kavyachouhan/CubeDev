"use client";

import { Bell } from "lucide-react";
import { useUser } from "@/components/UserProvider";
import { useConvexAuth, useQuery } from "convex/react";
import { useAccountQuery } from "@/lib/hooks/useAccountQuery";
import { api } from "@/convex/_generated/api";
import { useSeenReviews } from "@/lib/notifications/seen-reviews";
import { isInInbox } from "@/lib/notifications/types";

interface NotificationBellProps {
  onClick: () => void;
  collapsed?: boolean;
}

export default function NotificationBell({
  onClick,
  collapsed = false,
}: NotificationBellProps) {
  const { user } = useUser();
  const { isAuthenticated, isLoading } = useConvexAuth();

  // Fetch reviews for notifications
  const reviews = useQuery(
    api.trainerViews.getReviewNotifications,
    user?.convexId && isAuthenticated && !isLoading ? {} : "skip",
  );

  const inbox = useAccountQuery(api.notifications.list, user?.convexId ? {} : "skip");
  const seenReviews = useSeenReviews();

  // Calculate notification counts
  const now = Date.now();
  // Due algorithms are counted one by one below, so their reminder isn't.
  const unreadCount = (inbox ?? []).filter(
    (n) => !n.read && n.kind !== "algorithm_due" && isInInbox(n.kind, n.createdAt, now),
  ).length;
  const oneDayAgo = now - 24 * 60 * 60 * 1000;

  const overdue =
    reviews?.filter((r) => r.dueAt < oneDayAgo) || [];
  const dueToday =
    reviews?.filter(
      (r) =>
        r.dueAt >= oneDayAgo &&
        r.dueAt <= now,
    ) || [];
  const dueSoon =
    reviews?.filter(
      (r) =>
        r.dueAt > now &&
        r.dueAt < now + 24 * 60 * 60 * 1000,
    ) || [];

  // Combine all algorithm notifications and count how many are unseen
  const allAlgoReviews = [...overdue, ...dueToday, ...dueSoon];
  const unseenAlgorithmCount = allAlgoReviews.filter(
    (r) => !seenReviews.has(r.progressId),
  ).length;

  const notificationCount = unseenAlgorithmCount + unreadCount;
  const hasNotifications = notificationCount > 0;

  return (
    <button
      type="button"
      onClick={onClick}
      className={`icon-btn w-9 h-9 ${collapsed ? "mx-auto" : ""}`}
      title={`${notificationCount} notification${notificationCount !== 1 ? "s" : ""}`}
      aria-label={`Notifications: ${notificationCount} unread`}
    >
      <Bell className="w-5 h-5" aria-hidden />
      {hasNotifications && (
        <span
          aria-hidden
          className="absolute -top-0.5 -right-0.5 flex items-center justify-center min-w-4.5 h-4.5 px-1 bg-(--error) text-(--on-primary) text-[0.625rem] font-bold rounded-full font-inter ring-2 ring-(--surface)"
        >
          {notificationCount > 99 ? "99+" : notificationCount}
        </span>
      )}
    </button>
  );
}
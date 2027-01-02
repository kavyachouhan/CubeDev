"use client";

import { useState, useEffect } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useUser } from "@/components/UserProvider";
import {
  X,
  Calendar,
  Clock,
  CheckCircle2,
  Trophy,
  Flame,
  Target,
  Bell,
  GraduationCap,
  Megaphone,
  type LucideIcon,
} from "lucide-react";
// Offline, links to pages that need a connection are disabled.
import { OfflineLink as Link } from "@/components/offline/OfflineLink";
import { useAccountQuery } from "@/lib/hooks/useAccountQuery";
import { usePushDevice } from "@/lib/hooks/usePushDevice";
import { logger } from "@/lib/logger";
import { dismissPrompt, isPromptDismissed, isPushOffHere } from "@/lib/notifications/push-client";
import { markReviewsSeen } from "@/lib/notifications/seen-reviews";
import { isInInbox, kindLabel, type NotificationKind } from "@/lib/notifications/types";
import { useToast } from "@/components/ui/Toast";
import { Alert } from "@/components/ui/Alert";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import type { Id } from "@/convex/_generated/dataModel";

const KIND_STYLE: Record<NotificationKind, { icon: LucideIcon; color: string }> = {
  algorithm_due: { icon: GraduationCap, color: "var(--primary)" },
  daily_practice_reminder: { icon: Bell, color: "var(--primary)" },
  streak_alert: { icon: Flame, color: "var(--warning)" },
  weekly_summary: { icon: Trophy, color: "var(--primary)" },
  goal_progress: { icon: Target, color: "var(--success)" },
  admin_broadcast: { icon: Megaphone, color: "var(--accent)" },
  test: { icon: Bell, color: "var(--primary)" },
};

interface NotificationsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function NotificationsModal({
  isOpen,
  onClose,
}: NotificationsModalProps) {
  const { user } = useUser();
  const toast = useToast();
  const { support, subscribed, permission, enable } = usePushDevice();
  const [showPermissionBanner, setShowPermissionBanner] = useState(false);
  const [isRequestingPermission, setIsRequestingPermission] = useState(false);

  // Mutations
  const dismissNotification = useMutation(api.users.dismissNotification);
  const markAllRead = useMutation(api.notifications.markAllRead);
  const dismissInbox = useMutation(api.notifications.dismiss);
  const dismissAllInbox = useMutation(api.notifications.dismissAll);
  const recordClick = useMutation(api.notifications.recordClick);

  // Show permission prompt if needed
  useEffect(() => {
    setShowPermissionBanner(
      isOpen &&
        support === "supported" &&
        permission !== "denied" &&
        !subscribed &&
        !isPushOffHere() &&
        !isPromptDismissed(),
    );
  }, [isOpen, support, permission, subscribed]);

  // Fetch due reviews for notifications
  const dueReviews = useQuery(
    api.trainerViews.getReviewNotifications,
    user?.convexId ? {} : "skip",
  );

  const inbox = useAccountQuery(api.notifications.list, user?.convexId ? {} : "skip");
  const unread = inbox?.some((n) => !n.read) ?? false;

  const showError = (message: string) => (error: unknown) => {
    logger.error("notifications.inbox_failed", { error: String(error) });
    toast.error(message);
  };

  // Opening the list is reading it.
  useEffect(() => {
    if (!isOpen) return;
    if (dueReviews) markReviewsSeen(dueReviews.map((r) => r.progressId));
    if (unread) {
      markAllRead().catch((error) =>
        logger.warn("notifications.mark_read_failed", { error: String(error) }),
      );
    }
  }, [isOpen, dueReviews, unread, markAllRead]);

  if (!isOpen) return null;

  // Categorize reviews
  const now = Date.now();
  const oneDayAgo = now - 24 * 60 * 60 * 1000;
  // Due algorithms have their own sections below, so their reminder is left out.
  const inAppNotifications = (inbox ?? []).filter(
    (n) => n.kind !== "algorithm_due" && isInInbox(n.kind, n.createdAt, now),
  );

  const overdue =
    dueReviews?.filter((r) => r.dueAt < oneDayAgo) || [];
  const dueToday =
    dueReviews?.filter(
      (r) =>
        r.dueAt >= oneDayAgo &&
        r.dueAt <= now,
    ) || [];
  const dueSoon =
    dueReviews?.filter(
      (r) =>
        r.dueAt > now &&
        r.dueAt < now + 24 * 60 * 60 * 1000,
    ) || [];

  const formatTimeAgo = (timestamp: number) => {
    const diff = now - timestamp;
    const days = Math.floor(diff / (24 * 60 * 60 * 1000));
    const hours = Math.floor(diff / (60 * 60 * 1000));
    const minutes = Math.floor(diff / (60 * 1000));

    if (days > 0) return `${days}d ago`;
    if (hours > 0) return `${hours}h ago`;
    if (minutes > 0) return `${minutes}m ago`;
    return "Just now";
  };

  const formatDueTime = (timestamp: number) => {
    const diff = timestamp - now;
    const hours = Math.floor(diff / (60 * 60 * 1000));

    if (diff < 0) {
      return formatTimeAgo(timestamp);
    }

    if (hours < 24) return `In ${hours}h`;
    return new Date(timestamp).toLocaleDateString();
  };

  const totalNotifications =
    (dueReviews?.length || 0) + inAppNotifications.length;

  const handleEnableNotifications = async () => {
    setIsRequestingPermission(true);
    try {
      if ((await enable()) === "granted") {
        setShowPermissionBanner(false);
        toast.success("Notifications are on");
      }
    } catch (error) {
      showError("Couldn't turn on notifications. Please try again.")(error);
    } finally {
      setIsRequestingPermission(false);
    }
  };

  const handleDismissPrompt = () => {
    dismissPrompt();
    setShowPermissionBanner(false);
  };

  const handleDismissNotification = async (
    e: React.MouseEvent,
    progressId: Id<"userAlgorithmProgress">,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    if (user?.convexId) {
      await dismissNotification({
        userId: user.convexId as Id<"users">,
        progressId,
      });
    }
  };

  const handleDismissAll = async () => {
    try {
      if (user?.convexId && dueReviews) {
        for (const review of dueReviews) {
          await dismissNotification({
            userId: user.convexId as Id<"users">,
            progressId: review.progressId,
          });
        }
      }
      await dismissAllInbox();
    } catch (error) {
      showError("Couldn't dismiss everything. Please try again.")(error);
    }
  };

  return (
    <Modal open onClose={onClose} size="2xl" mobile="fullscreen">
      <Modal.Header
        title="Notifications"
        description={`${totalNotifications} new notification${
          totalNotifications !== 1 ? "s" : ""
        }`}
      />
      <Modal.Body>
        {/* Permission Banner */}
        {showPermissionBanner && (
          <Alert
            tone="info"
            className="mb-4"
            title="Turn on notifications"
            onDismiss={handleDismissPrompt}
            action={
              <div className="flex flex-col sm:flex-row gap-2">
                <Button
                  size="sm"
                  onClick={handleEnableNotifications}
                  loading={isRequestingPermission}
                  loadingText="Turning on…"
                >
                  Turn on
                </Button>
                <Button size="sm" variant="ghost" onClick={handleDismissPrompt}>
                  Maybe later
                </Button>
              </div>
            }
          >
            Get a daily reminder at the time you choose in Settings, even
            when CubeDev is closed.
          </Alert>
        )}

        {/* Notifications List */}
        <div className="space-y-4">
          {dueReviews === undefined || inbox === undefined ? (
            // Loading State
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="skeleton-box rounded-(--radius-panel) h-24"
                />
              ))}
            </div>
          ) : totalNotifications === 0 ? (
            <div className="flex flex-col items-center justify-center py-12">
              <div className="w-16 h-16 bg-(--surface-elevated) rounded-full flex items-center justify-center mb-4">
                <CheckCircle2 className="w-8 h-8 text-(--primary)" />
              </div>
              <h3 className="text-lg font-semibold text-(--text-primary) mb-2 font-statement">
                All Caught Up!
              </h3>
              <p className="text-sm text-(--text-muted) text-center max-w-sm font-inter">
                You have no new notifications. Great job keeping up with your
                schedule!
              </p>
            </div>
          ) : (
            <>
              {/* Reminders and announcements */}
              {inAppNotifications.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-(--primary) mb-3 font-statement flex items-center gap-2">
                    <Bell className="w-4 h-4" />
                    Latest ({inAppNotifications.length})
                  </h3>
                  <div className="space-y-2">
                    {inAppNotifications.map((notification) => {
                      const { icon: KindIcon, color } = KIND_STYLE[notification.kind];
                      return (
                      <div
                        key={notification.id}
                        className="relative timer-card bg-(--surface-elevated) border border-(--border) hover:border-(--primary)/40 transition-all p-4 group"
                        style={{
                          borderColor: `color-mix(in srgb, ${color} 20%, transparent)`,
                        }}
                      >
                        <Link
                          href={notification.url}
                          onClick={() => {
                            recordClick({ id: notification.id }).catch((error) =>
                              logger.warn("notifications.click_failed", { error: String(error) }),
                            );
                            onClose();
                          }}
                          className="block"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-1 pr-8">
                                <span
                                  className="text-xs font-medium font-inter px-2 py-0.5 rounded flex items-center gap-1"
                                  style={{
                                    color,
                                    backgroundColor: `color-mix(in srgb, ${color} 10%, transparent)`,
                                  }}
                                >
                                  <KindIcon className="w-4 h-4" aria-hidden />
                                  {kindLabel(notification.kind)}
                                </span>
                              </div>
                              <h4 className="text-sm font-semibold text-(--text-primary) mb-1 font-statement">
                                {notification.title}
                              </h4>
                              <p className="text-xs text-(--text-muted) font-inter mb-1">
                                {notification.body}
                              </p>
                              <span className="text-xs text-(--text-muted) font-inter flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {formatTimeAgo(notification.createdAt)}
                              </span>
                            </div>
                          </div>
                        </Link>
                        <button
                          onClick={() => {
                            dismissInbox({ id: notification.id }).catch(
                              showError("Couldn't dismiss that. Please try again."),
                            );
                          }}
                          aria-label={`Dismiss ${notification.title}`}
                          className="absolute top-3 right-3 p-1 text-(--text-muted) hover:text-(--text-primary) hover:bg-(--surface) rounded transition-colors z-10"
                          title="Dismiss notification"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Overdue Section */}
              {overdue.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-(--error) mb-3 font-statement flex items-center gap-2">
                    <Clock className="w-4 h-4" />
                    Overdue ({overdue.length})
                  </h3>
                  <div className="space-y-2">
                    {overdue.map((review) => (
                      <div
                        key={review.progressId}
                        className="relative timer-card bg-(--surface-elevated) border border-(--error)/20 hover:border-(--error)/40 transition-all p-4 group"
                      >
                        <Link
                          href={review.href}
                          onClick={onClose}
                          className="block"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-1 pr-8">
                                <span className="text-xs font-medium text-(--error) font-inter px-2 py-0.5 bg-(--error)/10 rounded">
                                  {review.setName}
                                </span>
                              </div>
                              <h4 className="text-sm font-semibold text-(--text-primary) mb-1 font-statement">
                                {review.name}
                              </h4>
                              <div className="flex items-center gap-4 text-xs text-(--text-muted) font-inter">
                                <span className="flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  {formatTimeAgo(
                                    review.dueAt,
                                  )}
                                </span>
                                <span>
                                  Stage: {review.stage}
                                </span>
                              </div>
                            </div>
                          </div>
                        </Link>
                        <button
                          onClick={(e) =>
                            handleDismissNotification(e, review.progressId)
                          }
                          className="absolute top-3 right-3 p-1 text-(--text-muted) hover:text-(--text-primary) hover:bg-(--surface) rounded transition-colors z-10"
                          title="Dismiss notification"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Due Today Section */}
              {dueToday.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-(--warning) mb-3 font-statement flex items-center gap-2">
                    <Calendar className="w-4 h-4" />
                    Due Today ({dueToday.length})
                  </h3>
                  <div className="space-y-2">
                    {dueToday.map((review) => (
                      <div
                        key={review.progressId}
                        className="relative timer-card bg-(--surface-elevated) border border-(--warning)/20 hover:border-(--warning)/40 transition-all p-4 group"
                      >
                        <Link
                          href={review.href}
                          onClick={onClose}
                          className="block"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-1 pr-8">
                                <span className="text-xs font-medium text-(--warning) font-inter px-2 py-0.5 bg-(--warning)/10 rounded">
                                  {review.setName}
                                </span>
                              </div>
                              <h4 className="text-sm font-semibold text-(--text-primary) mb-1 font-statement">
                                {review.name}
                              </h4>
                              <div className="flex items-center gap-4 text-xs text-(--text-muted) font-inter">
                                <span className="flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  {formatTimeAgo(
                                    review.dueAt,
                                  )}
                                </span>
                                <span>
                                  Stage: {review.stage}
                                </span>
                              </div>
                            </div>
                          </div>
                        </Link>
                        <button
                          onClick={(e) =>
                            handleDismissNotification(e, review.progressId)
                          }
                          className="absolute top-3 right-3 p-1 text-(--text-muted) hover:text-(--text-primary) hover:bg-(--surface) rounded transition-colors z-10"
                          title="Dismiss notification"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Due Soon Section */}
              {dueSoon.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-(--primary) mb-3 font-statement flex items-center gap-2">
                    <Calendar className="w-4 h-4" />
                    Due Soon ({dueSoon.length})
                  </h3>
                  <div className="space-y-2">
                    {dueSoon.map((review) => (
                      <div
                        key={review.progressId}
                        className="relative timer-card bg-(--surface-elevated) border border-(--border) hover:border-(--primary)/40 transition-all p-4 group"
                      >
                        <Link
                          href={review.href}
                          onClick={onClose}
                          className="block"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-1 pr-8">
                                <span className="text-xs font-medium text-(--primary) font-inter px-2 py-0.5 bg-(--primary)/10 rounded">
                                  {review.setName}
                                </span>
                              </div>
                              <h4 className="text-sm font-semibold text-(--text-primary) mb-1 font-statement">
                                {review.name}
                              </h4>
                              <div className="flex items-center gap-4 text-xs text-(--text-muted) font-inter">
                                <span className="flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  {formatDueTime(
                                    review.dueAt,
                                  )}
                                </span>
                                <span>
                                  Stage: {review.stage}
                                </span>
                              </div>
                            </div>
                          </div>
                        </Link>
                        <button
                          onClick={(e) =>
                            handleDismissNotification(e, review.progressId)
                          }
                          className="absolute top-3 right-3 p-1 text-(--text-muted) hover:text-(--text-primary) hover:bg-(--surface) rounded transition-colors z-10"
                          title="Dismiss notification"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

      </Modal.Body>
      {totalNotifications > 0 && (
        <Modal.Footer
          start={
            <Button variant="ghost" size="sm" onClick={handleDismissAll}>
              Dismiss all
            </Button>
          }
        >
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {(dueReviews?.length || 0) > 0 ? (
            <ButtonLink
              href="/cube-lab/algorithm-trainer/practice"
              onClick={onClose}
            >
              Practice algorithms
            </ButtonLink>
          ) : (
            <ButtonLink href="/cube-lab/coach" onClick={onClose}>
              Open coach
            </ButtonLink>
          )}
        </Modal.Footer>
      )}
    </Modal>
  );
}
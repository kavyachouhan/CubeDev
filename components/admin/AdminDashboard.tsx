"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useCachedQuery } from "@/lib/hooks/useAdminCache";
import { ADMIN_CACHE_KEYS, ADMIN_CACHE_TTLS } from "@/lib/admin-cache";
import {
  Users,
  Timer,
  MessageSquare,
  Mail,
  Trophy,
  Bell,
  GraduationCap,
  Medal,
  TrendingUp,
  Activity,
  Clock,
  UserPlus,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  RefreshCw,
} from "lucide-react";
import { AdminStatCard } from "./AdminStatCard";
import { AdminCollapsibleCard } from "./AdminCollapsibleCard";
import type { LucideIcon } from "lucide-react";
import { StatCardSkeleton, ListItemSkeleton } from "./AdminSkeletons";

// Recent Activity Item Component
function ActivityItem({
  type,
  description,
  timestamp,
}: {
  type: string;
  description: string;
  timestamp: number;
}) {
  const getIcon = () => {
    switch (type) {
      case "user_registration":
        return <UserPlus className="w-4 h-4 text-(--success)" />;
      case "feedback":
        return <MessageSquare className="w-4 h-4 text-(--info)" />;
      case "contact":
        return <Mail className="w-4 h-4 text-(--warning)" />;
      case "challenge_room":
        return <Trophy className="w-4 h-4 text-(--accent)" />;
      default:
        return <Activity className="w-4 h-4 text-(--text-muted)" />;
    }
  };

  const getTimeAgo = (ts: number) => {
    const seconds = Math.floor((Date.now() - ts) / 1000);
    if (seconds < 60) return "Just now";
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;
    return new Date(ts).toLocaleDateString();
  };

  return (
    <div className="flex items-start gap-3 py-3 border-b border-(--border) last:border-0">
      <div className="p-2 bg-(--surface-elevated) rounded-(--radius-control) shrink-0">
        {getIcon()}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm text-(--text-primary) font-inter truncate">
          {description}
        </p>
        <p className="text-xs text-(--text-muted) font-inter mt-0.5">
          {getTimeAgo(timestamp)}
        </p>
      </div>
    </div>
  );
}

export default function AdminDashboard() {
  const {
    data: systemStats,
    isLoading: statsLoading,
    isFetching: statsFetching,
    isFromCache: statsFromCache,
    refetch: refetchStats,
  } = useCachedQuery(
    api.admin.getSystemStats,
    {},
    {
      cacheKey: ADMIN_CACHE_KEYS.systemStats,
      ttl: ADMIN_CACHE_TTLS.dashboard,
    },
  );

  const {
    data: recentActivity,
    isFetching: activityFetching,
    refetch: refetchActivity,
  } = useCachedQuery(
    api.admin.getRecentActivity,
    { limit: 15 },
    {
      cacheKey: ADMIN_CACHE_KEYS.recentActivity(15),
      ttl: ADMIN_CACHE_TTLS.activity,
    },
  );

  const isLoading = statsLoading;
  const isFetching = statsFetching || activityFetching;
  const reminderRunLogs = useQuery(
    api.adminNotifications.getReminderRunMetricsLogs,
    { limit: 8 },
  );

  const handleRefresh = () => {
    refetchStats();
    refetchActivity();
  };

  return (
    <div className="min-h-full p-4 sm:p-6 lg:p-8">
      {/* Refresh Button */}
      <div className="flex justify-end mb-4">
        <button
          onClick={handleRefresh}
          disabled={isFetching}
          className="flex items-center gap-2 px-3 py-1.5 text-sm text-(--text-secondary) hover:text-(--primary) hover:bg-(--surface-elevated) rounded-(--radius-control) transition-colors disabled:opacity-50"
          title={
            statsFromCache
              ? "Data loaded from cache - Click to refresh"
              : "Refresh data"
          }
        >
          <RefreshCw
            className={`w-4 h-4 ${isFetching ? "animate-spin" : ""}`}
          />
          {isFetching ? "Refreshing..." : statsFromCache ? "Cached" : "Refresh"}
        </button>
      </div>

      {/* Primary Stats */}
      <AdminCollapsibleCard
        title="System Overview"
        defaultOpen={true}
        storageKey="admin-dashboard-overview"
      >
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
          {isLoading || !systemStats ? (
            <>
              <StatCardSkeleton />
              <StatCardSkeleton />
              <StatCardSkeleton />
              <StatCardSkeleton />
            </>
          ) : (
            <>
              <AdminStatCard
                title="Total Users"
                value={systemStats.users.total}
                icon={Users}
                iconColor="text-(--info)"
                iconBgColor="bg-(--info)/10"
              />
              <AdminStatCard
                title="Active Today"
                value={systemStats.users.activeDay}
                icon={TrendingUp}
                iconColor="text-(--success)"
                iconBgColor="bg-(--success)/10"
              />
              <AdminStatCard
                title="Total Solves"
                value={systemStats.solves.total}
                icon={Timer}
                iconColor="text-(--warning)"
                iconBgColor="bg-(--warning)/10"
              />
              <AdminStatCard
                title="Sessions"
                value={systemStats.sessions.total}
                icon={Clock}
                iconColor="text-(--accent)"
                iconBgColor="bg-(--accent)/10"
              />
            </>
          )}
        </div>
      </AdminCollapsibleCard>

      {/* Secondary Stats */}
      <div className="mt-4 sm:mt-6">
        <AdminCollapsibleCard
          title="Features Overview"
          defaultOpen={true}
          storageKey="admin-dashboard-features"
        >
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
            {isLoading || !systemStats ? (
              <>
                <StatCardSkeleton />
                <StatCardSkeleton />
                <StatCardSkeleton />
                <StatCardSkeleton />
                <StatCardSkeleton />
              </>
            ) : (
              <>
                <AdminStatCard
                  title="Challenge Rooms"
                  value={systemStats.challengeRooms.total}
                  icon={Trophy}
                  iconColor="text-(--warning)"
                  iconBgColor="bg-(--warning)/10"
                />
                <AdminStatCard
                  title="Feedback"
                  value={systemStats.feedback.total}
                  icon={MessageSquare}
                  iconColor="text-(--primary)"
                  iconBgColor="bg-(--primary)/10"
                />
                <AdminStatCard
                  title="Contact Messages"
                  value={systemStats.contact.total}
                  icon={Mail}
                  iconColor="text-(--accent)"
                  iconBgColor="bg-(--accent)/10"
                />
                <AdminStatCard
                  title="Push Subs"
                  value={systemStats.pushSubscriptions.active}
                  icon={Bell}
                  iconColor="text-(--accent)"
                  iconBgColor="bg-(--accent)/10"
                />
                <AdminStatCard
                  title="Coach Profiles"
                  value={systemStats.coach.totalProfiles}
                  icon={GraduationCap}
                  iconColor="text-(--primary)"
                  iconBgColor="bg-(--primary)/10"
                />
              </>
            )}
          </div>

          {/* Additional Stats Row */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4 mt-3 sm:mt-4">
            {isLoading || !systemStats ? (
              <>
                <StatCardSkeleton />
                <StatCardSkeleton />
                <StatCardSkeleton />
              </>
            ) : (
              <>
                <AdminStatCard
                  title="Algorithm Progress"
                  value={systemStats.algorithms.totalProgress}
                  icon={BookOpen}
                  iconColor="text-(--error)"
                  iconBgColor="bg-(--error)/10"
                />
                <AdminStatCard
                  title="Competition Sims"
                  value={systemStats.competitions.total}
                  icon={Medal}
                  iconColor="text-(--warning)"
                  iconBgColor="bg-(--warning)/10"
                />
                <AdminStatCard
                  title="Active This Week"
                  value={systemStats.users.activeWeek}
                  icon={Activity}
                  iconColor="text-(--success)"
                  iconBgColor="bg-(--success)/10"
                />
              </>
            )}
          </div>
        </AdminCollapsibleCard>
      </div>

      {/* Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 mt-4 sm:mt-6 items-start">
        {/* Recent Activity */}
        <AdminCollapsibleCard
          title="Recent Activity"
          defaultOpen={true}
          storageKey="admin-dashboard-activity"
        >
          <div className="max-h-80 overflow-y-auto -mx-1 px-1">
            {recentActivity === undefined ? (
              <div className="space-y-3">
                {[...Array(5)].map((_, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-3 py-3 animate-pulse"
                  >
                    <div className="w-8 h-8 bg-(--surface-elevated) rounded-(--radius-control) shrink-0" />
                    <div className="flex-1">
                      <div className="h-4 w-3/4 bg-(--surface-elevated) rounded" />
                      <div className="h-3 w-16 bg-(--surface-elevated) rounded mt-1" />
                    </div>
                  </div>
                ))}
              </div>
            ) : recentActivity.length === 0 ? (
              <p className="text-(--text-muted) text-sm font-inter py-4 text-center">
                No recent activity
              </p>
            ) : (
              recentActivity.map((activity, index) => (
                <ActivityItem
                  key={index}
                  type={activity.type}
                  description={activity.description}
                  timestamp={activity.timestamp}
                />
              ))
            )}
          </div>
        </AdminCollapsibleCard>

        {/* User Activity Breakdown */}
        <AdminCollapsibleCard
          title="User Activity Breakdown"
          defaultOpen={true}
          storageKey="admin-dashboard-breakdown"
        >
          {isLoading || !systemStats ? (
            <div className="space-y-4 animate-pulse">
              {[...Array(4)].map((_, i) => (
                <div key={i}>
                  <div className="flex justify-between mb-2">
                    <div className="h-4 w-24 bg-(--surface-elevated) rounded" />
                    <div className="h-4 w-12 bg-(--surface-elevated) rounded" />
                  </div>
                  <div className="h-2 bg-(--surface-elevated) rounded-full" />
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Active Today Progress */}
              <div>
                <div className="flex justify-between mb-2">
                  <span className="text-sm text-(--text-secondary) font-inter">
                    Active Today
                  </span>
                  <span className="text-sm font-medium text-(--text-primary) font-inter">
                    {systemStats.users.activeDay} / {systemStats.users.total}
                  </span>
                </div>
                <div className="h-2 bg-(--surface-elevated) rounded-full overflow-hidden">
                  <div
                    className="h-full bg-(--info) rounded-full transition-all"
                    style={{
                      width: `${systemStats.users.total > 0 ? Math.min((systemStats.users.activeDay / systemStats.users.total) * 100, 100) : 0}%`,
                    }}
                  />
                </div>
              </div>

              {/* Active This Week Progress */}
              <div>
                <div className="flex justify-between mb-2">
                  <span className="text-sm text-(--text-secondary) font-inter">
                    Active This Week
                  </span>
                  <span className="text-sm font-medium text-(--text-primary) font-inter">
                    {systemStats.users.activeWeek} / {systemStats.users.total}
                  </span>
                </div>
                <div className="h-2 bg-(--surface-elevated) rounded-full overflow-hidden">
                  <div
                    className="h-full bg-(--success) rounded-full transition-all"
                    style={{
                      width: `${systemStats.users.total > 0 ? Math.min((systemStats.users.activeWeek / systemStats.users.total) * 100, 100) : 0}%`,
                    }}
                  />
                </div>
              </div>

              {/* Active This Month Progress */}
              <div>
                <div className="flex justify-between mb-2">
                  <span className="text-sm text-(--text-secondary) font-inter">
                    Active This Month
                  </span>
                  <span className="text-sm font-medium text-(--text-primary) font-inter">
                    {systemStats.users.activeMonth} / {systemStats.users.total}
                  </span>
                </div>
                <div className="h-2 bg-(--surface-elevated) rounded-full overflow-hidden">
                  <div
                    className="h-full bg-(--warning) rounded-full transition-all"
                    style={{
                      width: `${systemStats.users.total > 0 ? Math.min((systemStats.users.activeMonth / systemStats.users.total) * 100, 100) : 0}%`,
                    }}
                  />
                </div>
              </div>

              {/* Challenge Room Activity */}
              <div>
                <div className="flex justify-between mb-2">
                  <span className="text-sm text-(--text-secondary) font-inter">
                    Active Challenge Rooms
                  </span>
                  <span className="text-sm font-medium text-(--text-primary) font-inter">
                    {systemStats.challengeRooms.active} /{" "}
                    {systemStats.challengeRooms.total}
                  </span>
                </div>
                <div className="h-2 bg-(--surface-elevated) rounded-full overflow-hidden">
                  <div
                    className="h-full bg-(--accent) rounded-full transition-all"
                    style={{
                      width: `${systemStats.challengeRooms.total > 0 ? Math.min((systemStats.challengeRooms.active / systemStats.challengeRooms.total) * 100, 100) : 0}%`,
                    }}
                  />
                </div>
              </div>

              {/* Competition Completion */}
              <div>
                <div className="flex justify-between mb-2">
                  <span className="text-sm text-(--text-secondary) font-inter">
                    Completed Simulations
                  </span>
                  <span className="text-sm font-medium text-(--text-primary) font-inter">
                    {systemStats.competitions.completed} /{" "}
                    {systemStats.competitions.total}
                  </span>
                </div>
                <div className="h-2 bg-(--surface-elevated) rounded-full overflow-hidden">
                  <div
                    className="h-full bg-(--primary) rounded-full transition-all"
                    style={{
                      width: `${systemStats.competitions.total > 0 ? Math.min((systemStats.competitions.completed / systemStats.competitions.total) * 100, 100) : 0}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          )}
        </AdminCollapsibleCard>
      </div>

      <div className="mt-4 sm:mt-6">
        <AdminCollapsibleCard
          title="Reminder Runs"
          defaultOpen={true}
          storageKey="admin-dashboard-reminder-observability"
        >
          {reminderRunLogs === undefined ? (
            <div className="space-y-3">
              {[...Array(4)].map((_, i) => (
                <div
                  key={i}
                  className="bg-(--surface-elevated) rounded-(--radius-control) p-3 border border-(--border) animate-pulse"
                >
                  <div className="h-4 w-32 bg-(--surface) rounded mb-2" />
                  <div className="h-3 w-56 bg-(--surface) rounded" />
                </div>
              ))}
            </div>
          ) : reminderRunLogs.length === 0 ? (
            <p className="text-(--text-muted) text-sm font-inter py-4 text-center">
              No reminders have been due yet
            </p>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {reminderRunLogs.map((run) => (
                <div
                  key={run._id}
                  className="bg-(--surface-elevated) rounded-(--radius-control) p-3 border border-(--border)"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs px-2 py-0.5 bg-(--surface) text-(--text-muted) rounded-full font-inter">
                      {run.type.replace(/_/g, " ")}
                    </span>
                    <span className="text-[10px] sm:text-xs text-(--text-muted) font-inter">
                      {new Date(run.runAt).toLocaleString("en-US", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-2 md:grid-cols-4 gap-2 text-xs font-inter text-(--text-secondary)">
                    <span>
                      Due:{" "}
                      <span className="text-(--text-primary)">
                        {run.eligible}
                      </span>
                    </span>
                    <span>
                      Queued: <span className="text-(--success)">{run.sent}</span>
                    </span>
                    <span>
                      Already sent:{" "}
                      <span className="text-(--warning)">
                        {run.skippedDedup}
                      </span>
                    </span>
                    <span>
                      Nothing to send:{" "}
                      <span className="text-(--primary)">
                        {run.skippedPracticedToday}
                      </span>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </AdminCollapsibleCard>
      </div>
    </div>
  );
}

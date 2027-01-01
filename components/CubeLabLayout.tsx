"use client";

import { Fragment, useMemo, useState } from "react";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Compass,
  GraduationCap,
  Medal,
  Timer,
  Trophy,
  MessageSquare,
} from "lucide-react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useUser } from "@/components/UserProvider";
import { useSessionEnded, useSignOut } from "@/components/offline/OfflineSyncProvider";
import { useFeedback } from "@/components/feedback/FeedbackProvider";
import { getAvatarUrl } from "@/lib/avatar";
import SidebarUserDropdown from "@/components/SidebarUserDropdown";
import NotificationBell from "@/components/NotificationBell";
import NotificationsModal from "@/components/NotificationsModal";
import NotificationService from "@/components/NotificationService";
import CoachingNotificationService from "@/components/CoachingNotificationService";
import FeatureRibbon, { RibbonVariant } from "@/components/FeatureRibbon";
import { AppShell } from "@/components/layout/AppShell";
import type { NavSection } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { OfflineFiles } from "@/components/pwa/OfflineFiles";
import { wcaSignInHref } from "@/lib/wca-config";
import { UNAVAILABLE_OFFLINE } from "@/lib/offline/offline-pages";
import { practiceHref } from "@/lib/algorithms/practice-url";
import { SyncStatusButton } from "@/components/offline/SyncStatus";
import { TrainerPackKeeper } from "@/components/algorithm/TrainerPackKeeper";
import { OfflineGate, useIsOffline } from "@/components/offline/OfflineGate";

interface CubeLabLayoutProps {
  children: React.ReactNode;
  activeSection: string;
  isTimerFocusMode?: boolean;
}

const SECTIONS: Omit<NavSection, "badge" | "dot">[] = [
  {
    id: "timer",
    name: "Timer",
    icon: Timer,
    description: "Advanced timing with analytics",
    href: "/cube-lab/timer",
  },
  {
    id: "statistics",
    name: "Statistics",
    icon: BarChart3,
    description: "Performance analysis & trends",
    href: "/cube-lab/statistics",
  },
  {
    id: "algorithm-trainer",
    name: "Algorithm Trainer",
    icon: GraduationCap,
    description: "Learn & master algorithms",
    href: "/cube-lab/algorithm-trainer",
  },
  {
    id: "coach",
    name: "Coach",
    icon: Compass,
    description: "Personalized training & goals",
    href: "/cube-lab/coach",
  },
  {
    id: "competitions",
    name: "Competitions",
    icon: Medal,
    description: "Competition simulation & practice",
    href: "/cube-lab/competitions",
  },
  {
    id: "challenges",
    name: "Challenge Rooms",
    icon: Trophy,
    description: "Compete in scramble rooms",
    href: "/cube-lab/challenges",
  },
];

/**
 * Sections that need a connection, by nav id. Offline their pages show why
 * instead of loading forever, and their nav items are disabled. (Timer,
 * Statistics and Algorithm Trainer practice work offline.)
 */
const ONLINE_ONLY: Record<string, string> = {
  coach: "Coach needs the internet to load your plan and goals.",
  competitions: "Competitions need the internet to load real events and save your runs.",
  challenges: "Challenge Rooms are live, so they need the internet.",
  cubie: "Cubie needs the internet to answer your questions.",
  chat: "Chat needs the internet.",
  feedback: "Sending feedback needs the internet.",
};

export default function CubeLabLayout({
  children,
  activeSection,
  isTimerFocusMode = false,
}: CubeLabLayoutProps) {
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const { user } = useUser();
  const signOut = useSignOut();
  const pathname = usePathname();
  const activeLabels = useQuery(api.featureLabels.getActiveLabels);
  const { entryFor, openFeedback } = useFeedback();
  const feedbackEntry = entryFor("sidebar");
  const offline = useIsOffline();
  const sessionEnded = useSessionEnded();

  const sections = useMemo<NavSection[]>(() => {
    const labels = new Map<string, RibbonVariant>();
    (activeLabels ?? []).forEach((label) =>
      labels.set(label.featureKey, label.labelType as RibbonVariant),
    );
    const nav: NavSection[] = SECTIONS.map((section) => {
      const variant = labels.get(section.id);
      return {
        ...section,
        dot: Boolean(variant),
        badge: variant ? (
          <FeatureRibbon
            variant={variant}
            position="top-right"
            isActive={activeSection === section.id}
          />
        ) : undefined,
      };
    });
    // Admin-configured feedback form shown as a sidebar action.
    if (feedbackEntry) {
      nav.push({
        id: "feedback",
        name: feedbackEntry.label,
        description: "Tell us what to improve",
        icon: MessageSquare,
        onClick: () => openFeedback(feedbackEntry.form.slug),
      });
    }
    if (!offline) return nav;
    return nav.map((section) => {
      if (ONLINE_ONLY[section.id]) {
        return { ...section, disabled: true, disabledReason: UNAVAILABLE_OFFLINE };
      }
      // Of the trainer, practice is the part that works offline.
      return section.id === "algorithm-trainer"
        ? {
            ...section,
            href: practiceHref({ mode: "due" }),
            description: "Practice available offline",
          }
        : section;
    });
  }, [activeLabels, activeSection, feedbackEntry, openFeedback, offline]);

  const offlineReason = ONLINE_ONLY[activeSection];
  // A round being timed must not disappear because the connection dropped.
  const inSimulation = /\/simulate\/[^/]+$/.test(pathname);

  const openNotifications = () => setNotificationsOpen(true);
  const avatarUrl = user ? getAvatarUrl(user.avatar) : undefined;

  return (
    <AppShell
      sections={sections}
      activeSection={activeSection}
      brand={
        <>
          Cube <span className="text-(--primary)">Lab</span>
        </>
      }
      brandHref="/cube-lab/timer"
      tag={
        <Badge tone="warning" shape="pill" size="md">
          Beta
        </Badge>
      }
      storageKey="cubelab-sidebar-collapsed"
      extraTitles={{ settings: "Settings", cubie: "Cubie", chat: "Chat" }}
      fallbackTitle="Cube Lab"
      focusMode={isTimerFocusMode}
      headerActions={(collapsed) => (
        <div className={collapsed ? "flex flex-col items-center gap-3" : "flex items-center gap-2"}>
          <SyncStatusButton variant={collapsed ? "icon" : "full"} />
          <NotificationBell onClick={openNotifications} collapsed={collapsed} />
        </div>
      )}
      mobileActions={(openDrawer) => (
        <>
          <SyncStatusButton />
          <NotificationBell onClick={openNotifications} />
          {user && avatarUrl && (
            <button
              type="button"
              onClick={openDrawer}
              aria-label={`${user.name}: open menu`}
              className="p-1 rounded-full hover:bg-(--surface-elevated) transition-colors"
            >
              <Image
                src={avatarUrl}
                alt=""
                width={32}
                height={32}
                className="w-8 h-8 rounded-full object-cover border border-(--primary)/50"
              />
            </button>
          )}
        </>
      )}
      footer={(collapsed) =>
        user ? (
          <SidebarUserDropdown user={user} onSignOut={signOut} collapsed={collapsed} />
        ) : null
      }
      footerNote={`© ${new Date().getFullYear()} CubeDev. Built for the cubing community.`}
      portals={
        <>
          <NotificationsModal
            isOpen={notificationsOpen}
            onClose={() => setNotificationsOpen(false)}
          />
          <NotificationService />
          <CoachingNotificationService />
          {user && <OfflineFiles />}
          {/* Trainer pages keep the offline pack themselves. */}
          {activeSection !== "algorithm-trainer" && <TrainerPackKeeper />}
        </>
      }
    >
      {user && sessionEnded && (
        <div className="container-responsive pt-4">
          <Alert
            tone="warning"
            title="Sign in again to keep syncing"
            action={
              <Button
                size="sm"
                onClick={() => {
                  window.location.href = wcaSignInHref(window.location.pathname);
                }}
              >
                Sign in
              </Button>
            }
          >
            Your session has ended. What you do in the timer and in practice is still saved on
            this device and syncs once you&apos;re signed in.
          </Alert>
        </div>
      )}
      <Fragment key="page">
        {offlineReason ? (
          <OfflineGate reason={offlineReason} keepInView={inSimulation}>
            {children}
          </OfflineGate>
        ) : (
          children
        )}
      </Fragment>
    </AppShell>
  );
}

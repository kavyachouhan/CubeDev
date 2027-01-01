"use client";

import type { ReactNode } from "react";
import { OfflineLink } from "@/components/offline/OfflineLink";
import { BarChart3, CalendarCheck, Dumbbell, GraduationCap, Library, RotateCcw } from "lucide-react";
import CubeLabLayout from "@/components/CubeLabLayout";
import ProtectedRoute from "@/components/ProtectedRoute";
import { cx } from "@/lib/cx";
import { OfflineGate, type OfflineChoice } from "@/components/offline/OfflineGate";
import { practiceHref } from "@/lib/algorithms/practice-url";
import { TrainerPackKeeper } from "./TrainerPackKeeper";

const SECTIONS = [
  { id: "today", label: "Today", href: "/cube-lab/algorithm-trainer", Icon: CalendarCheck },
  { id: "library", label: "Library", href: "/cube-lab/algorithm-trainer/library", Icon: Library },
  { id: "progress", label: "Progress", href: "/cube-lab/algorithm-trainer/stats", Icon: BarChart3 },
] as const;

interface TrainerShellProps {
  /** Highlights a section and shows the section links; omit on focused pages. */
  section?: (typeof SECTIONS)[number]["id"];
  /** Set and case pages are public; everything else needs an account. */
  isPublic?: boolean;
  /** Practice works offline (from the stored pack); every other page needs a connection. */
  worksOffline?: boolean;
  children: ReactNode;
}

/** Offline, the trainer's other pages point to the practice that still works. */
const OFFLINE_PRACTICE: OfflineChoice[] = [
  {
    href: practiceHref({ mode: "due" }),
    icon: <RotateCcw aria-hidden />,
    title: "Review due",
    detail: "The algorithms ready for review today.",
  },
  {
    href: practiceHref({ mode: "learn" }),
    icon: <GraduationCap aria-hidden />,
    title: "Learn new",
    detail: "The next ones in your plan.",
  },
  {
    href: practiceHref({ mode: "weak" }),
    icon: <Dumbbell aria-hidden />,
    title: "Weak algorithms",
    detail: "The ones you miss most often.",
  },
];

const OFFLINE_REASONS: Record<string, string> = {
  today: "Your Today plan needs the internet.",
  library: "The library needs the internet.",
  progress: "Your progress charts need the internet.",
};

export default function TrainerShell({
  section,
  isPublic,
  worksOffline = false,
  children,
}: TrainerShellProps) {
  const page = (
    <CubeLabLayout activeSection="algorithm-trainer">
      <div className="container-responsive py-4 md:py-8">
        {section && (
          <nav
            aria-label="Algorithm Trainer"
            data-tour="trainer-sections"
            className="flex gap-1 border-b border-(--border) mb-4 md:mb-6 overflow-x-auto scrollbar-hide"
          >
            {SECTIONS.map(({ id, label, href, Icon }) => (
              <OfflineLink
                live
                key={id}
                href={href}
                aria-current={id === section ? "page" : undefined}
                className={cx(
                  "-mb-px inline-flex flex-1 sm:flex-none items-center justify-center gap-2 px-3 sm:px-4 min-h-11 text-sm font-medium font-inter whitespace-nowrap border-b-2 transition-colors duration-(--duration-fast)",
                  id === section
                    ? "border-(--primary) text-(--primary)"
                    : "border-transparent text-(--text-secondary) hover:text-(--text-primary) hover:border-(--border-hover)",
                )}
              >
                <Icon aria-hidden className="w-4 h-4" />
                {label}
              </OfflineLink>
            ))}
          </nav>
        )}
        {worksOffline ? (
          children
        ) : (
          <OfflineGate
            reason={(section && OFFLINE_REASONS[section]) ?? "This page needs the internet."}
            choices={OFFLINE_PRACTICE}
            choicesHeading="Practice still works offline"
          >
            {children}
          </OfflineGate>
        )}
        <TrainerPackKeeper always />
      </div>
    </CubeLabLayout>
  );
  return isPublic ? page : <ProtectedRoute>{page}</ProtectedRoute>;
}

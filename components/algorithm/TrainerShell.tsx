"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { BarChart3, CalendarCheck, Library } from "lucide-react";
import CubeLabLayout from "@/components/CubeLabLayout";
import ProtectedRoute from "@/components/ProtectedRoute";
import { cx } from "@/lib/cx";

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
  children: ReactNode;
}

/** Page frame for the trainer: app layout, section links and content width. */
export default function TrainerShell({ section, isPublic, children }: TrainerShellProps) {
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
              <Link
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
              </Link>
            ))}
          </nav>
        )}
        {children}
      </div>
    </CubeLabLayout>
  );
  return isPublic ? page : <ProtectedRoute>{page}</ProtectedRoute>;
}

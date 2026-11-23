import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { TOOLS, toolHref } from "@/lib/wca-tools/registry";
import { TOOL_ICONS } from "./tool-icons";

/** The WCA Tools hub: one card per tool. */
export function WcaToolsLanding() {
  return (
    <div className="container-responsive py-8">
      {/* Same header as the other public pages (Cubers, About, Credits). */}
      <div className="text-center mb-8">
        <h1 className="text-3xl md:text-5xl font-bold text-(--text-primary) font-statement mb-4">
          WCA <span className="text-(--primary)">Tools</span>
        </h1>
        <p className="text-(--text-secondary) md:text-2xl max-w-2xl mx-auto font-inter">
          Calculators and rankings for competition day. Free, no account needed.
        </p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 sm:gap-4">
        {TOOLS.map((tool) => {
          const Icon = TOOL_ICONS[tool.icon];
          return (
            <li key={tool.slug}>
              <Link href={toolHref(tool.slug)} className="timer-card group flex h-full items-center gap-4">
                <div className="shrink-0 p-3 bg-(--primary)/10 rounded-(--radius-control)">
                  <Icon className="w-6 h-6 text-(--primary)" aria-hidden />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="type-card-title group-hover:text-(--primary) transition-colors">
                    {tool.title}
                  </h2>
                  <p className="text-sm text-(--text-muted) font-inter">{tool.tagline}</p>
                </div>
                <ChevronRight
                  className="w-5 h-5 shrink-0 text-(--text-muted) transition-transform group-hover:translate-x-0.5"
                  aria-hidden
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

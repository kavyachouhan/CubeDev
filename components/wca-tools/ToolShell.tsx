import type { ReactNode } from "react";
import { PageHeader } from "@/components/ui";
import type { ToolDefinition } from "@/lib/wca-tools/registry";
import { MethodologyCard } from "./MethodologyCard";

interface ToolShellProps {
  tool: ToolDefinition;
  children: ReactNode;
}

/** Page frame shared by every tool: header, the tool, then its methodology. */
export function ToolShell({ tool, children }: ToolShellProps) {
  return (
    <div className="container-responsive py-4 md:py-8 space-y-4 md:space-y-6">
      <PageHeader
        back={{ href: "/wca-tools", label: "WCA Tools" }}
        title={tool.title}
        description={tool.description}
        className="mb-0! md:mb-0!"
      />
      {children}
      <MethodologyCard tool={tool} />
    </div>
  );
}

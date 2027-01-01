import type { ReactNode } from "react";
import { PageHeader } from "@/components/ui";
import type { ToolDefinition } from "@/lib/wca-tools/registry";
import { MethodologyCard } from "./MethodologyCard";
import { Calculator } from "lucide-react";
import { OFFLINE_FEATURES, OfflineGate } from "@/components/offline/OfflineGate";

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
      {tool.worksOffline ? (
        children
      ) : (
        <OfflineGate
          variant="inline"
          basis="site"
          reason="This tool looks up results from the WCA, so it needs the internet."
          choicesHeading="Works offline"
          choices={[
            {
              href: "/wca-tools/average-calculator",
              icon: <Calculator aria-hidden />,
              title: "Average & Target Calculator",
              detail: "Averages, best and worst possible, and what you need to hit a target.",
            },
            OFFLINE_FEATURES[0],
          ]}
        >
          {children}
        </OfflineGate>
      )}
      <MethodologyCard tool={tool} />
    </div>
  );
}

"use client";

import Link from "next/link";
import { CollapsibleCard, useCollapsed } from "@/components/ui";
import type { ToolDefinition } from "@/lib/wca-tools/registry";

interface MethodologyCardProps {
  tool: ToolDefinition;
}

/** How a tool calculates its result. Sources live on the Credits page. */
export function MethodologyCard({ tool }: MethodologyCardProps) {
  const { open, onOpenChange } = useCollapsed("wca-tools-methodology-open", true);
  const { methodology, dataSources } = tool;
  return (
    <CollapsibleCard
      title="How it's calculated"
      open={open}
      onOpenChange={onOpenChange}
      variant="static"
    >
      <p className="type-body text-(--text-primary)">{methodology.summary}</p>
      <ol className="mt-3 list-decimal pl-5 space-y-2 type-body marker:text-(--text-muted)">
        {methodology.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <p className="mt-4 type-caption">
        Data: {dataSources.join("; ")}. Sources and references are on the{" "}
        <Link href="/credits#wca-tools" className="text-(--primary) hover:underline">
          Credits
        </Link>{" "}
        page.
      </p>
    </CollapsibleCard>
  );
}

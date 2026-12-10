"use client";

import { TOOL_COMPONENTS } from "./tool-components";

/** Renders a tool by slug. The route only passes registered slugs. */
export function ToolRenderer({ slug }: { slug: string }) {
  const Tool = TOOL_COMPONENTS[slug];
  return Tool ? <Tool /> : null;
}

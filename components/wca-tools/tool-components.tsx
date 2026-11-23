"use client";

import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import { ToolLoading } from "./ToolStatus";

/**
 * Tool slug → component. Each tool is its own chunk, so the landing page and
 * other tools don't ship its code. Every registry slug must be mapped here
 * (enforced by tests/unit/wca-tools/registry.test.ts).
 */
const loading = () => <ToolLoading label="Loading tool" />;

export const TOOL_COMPONENTS: Record<string, ComponentType> = {
  "average-calculator": dynamic(() => import("./tools/AverageCalculatorTool"), { loading }),
  kinch: dynamic(() => import("./tools/KinchTool"), { loading }),
  "sum-of-ranks": dynamic(() => import("./tools/SumOfRanksTool"), { loading }),
  compare: dynamic(() => import("./tools/CompareTool"), { loading }),
  "wca-birthday": dynamic(() => import("./tools/WcaBirthdayTool"), { loading }),
  "record-streak": dynamic(() => import("./tools/RecordStreakTool"), { loading }),
};

/** Slugs with a component, for the registry test. */
export const MAPPED_TOOL_SLUGS = Object.keys(TOOL_COMPONENTS);

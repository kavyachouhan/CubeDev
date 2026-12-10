import { Cake, Calculator, Flame, Sigma, Trophy, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ToolIconName } from "@/lib/wca-tools/registry";

/** Resolves registry icon names to lucide icons. */
export const TOOL_ICONS: Record<ToolIconName, LucideIcon> = {
  trophy: Trophy,
  sigma: Sigma,
  calculator: Calculator,
  users: Users,
  cake: Cake,
  flame: Flame,
};

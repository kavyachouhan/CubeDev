"use client";

import { Flag, Globe, Map } from "lucide-react";
import { scopeLabel } from "@/lib/wca-tools/scope";
import type { ScopeKind, WcaPerson } from "@/lib/wca-tools/types";
import { ToolFilter } from "./ToolFilter";

interface ScopeControlProps {
  value: ScopeKind;
  onChange: (scope: ScopeKind) => void;
  /** Labels continent and country with this person's regions. */
  person?: WcaPerson;
}

const GENERIC: Record<ScopeKind, string> = {
  world: "World",
  continent: "Continent",
  country: "Country",
};

/** World / continent / country ranking scope. */
export function ScopeControl({ value, onChange, person }: ScopeControlProps) {
  const label = (scope: ScopeKind) => (person ? scopeLabel(person, scope) : GENERIC[scope]);
  return (
    <ToolFilter
      label="Ranking scope"
      value={value}
      onChange={onChange}
      options={[
        { value: "world", label: label("world"), icon: <Globe /> },
        { value: "continent", label: label("continent"), icon: <Map /> },
        { value: "country", label: label("country"), icon: <Flag /> },
      ]}
    />
  );
}

"use client";

import { useState } from "react";
import { useConvex } from "convex/react";
import { ShieldCheck, Stethoscope } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  PaginationFooter,
  ProgressBar,
  SelectMenu,
  usePagination,
} from "@/components/ui";
import type { HealthIssue } from "@/lib/algorithms/catalog-health";
import { logger } from "@/lib/logger";
import type { OpenCase } from "./AdminAlgorithms";

interface CatalogHealthProps {
  /** Kept by the page, so results survive opening a case to fix it. */
  issues: HealthIssue[] | null;
  onChecked: (issues: HealthIssue[]) => void;
  sets: Array<{ _id: Id<"algorithmSets">; slug?: string; name: string }>;
  onOpenCase: OpenCase;
}

/** Tests every algorithm on a cube model and lists what looks wrong. Never changes data. */
export function CatalogHealth({ issues, onChecked, sets, onOpenCase }: CatalogHealthProps) {
  const convex = useConvex();
  const [progress, setProgress] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState("all");

  const visible = (issues ?? []).filter(
    (issue) => filter === "all" || issue.setSlug === filter,
  );
  const pager = usePagination({ total: visible.length, pageSize: 10, resetKeys: [filter, issues] });
  const errors = (issues ?? []).filter((issue) => issue.severity === "error").length;
  const affected = [...new Map((issues ?? []).map((i) => [i.setSlug, i.setName]))];

  const check = async () => {
    setFailed(false);
    setProgress(0);
    try {
      const [catalog, { checkCatalog }] = await Promise.all([
        convex.query(api.adminAlgorithms.getCatalog, {}),
        // Brings in the cube model, so it loads only when asked for.
        import("@/lib/algorithms/catalog-health"),
      ]);
      onChecked(await checkCatalog(catalog, setProgress));
      setFilter("all");
    } catch (error) {
      logger.error("admin_algorithms.health_failed", { error: String(error) });
      setFailed(true);
    } finally {
      setProgress(null);
    }
  };

  const open = (issue: HealthIssue) => {
    const set = sets.find((s) => s._id && (s.slug ?? s.name.toLowerCase()) === issue.setSlug);
    if (!set || !issue.caseId || !issue.caseName) return;
    onOpenCase({
      setId: set._id,
      setName: set.name,
      caseId: issue.caseId as Id<"algorithmCases">,
      caseName: issue.caseName,
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <p className="type-body max-w-2xl">
          Runs last-layer algorithms on a cube to find ones that don&apos;t solve their case, and
          looks for duplicates and missing details in every set.
        </p>
        <Button
          onClick={() => void check()}
          loading={progress !== null}
          loadingText="Checking…"
          iconLeft={<Stethoscope aria-hidden className="w-4 h-4" />}
          className="shrink-0"
        >
          {issues ? "Check again" : "Check catalog"}
        </Button>
      </div>

      {progress !== null && (
        <ProgressBar value={Math.round(progress * 100)} label="Checking the catalog" />
      )}
      {failed && <Alert tone="error">The check couldn&apos;t finish. Please try again.</Alert>}

      {issues?.length === 0 && (
        <EmptyState
          icon={<ShieldCheck />}
          title="No problems found"
          description="Every algorithm passed."
        />
      )}

      {issues && issues.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="danger">{errors} to fix</Badge>
            <Badge tone="warning">{issues.length - errors} worth a look</Badge>
            {affected.length > 1 && (
              <SelectMenu
                label="Set"
                size="sm"
                fullWidth={false}
                className="w-full sm:w-44 sm:ml-auto"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "all", label: "All sets" },
                  ...affected.map(([value, label]) => ({ value, label })),
                ]}
              />
            )}
          </div>
          <ul className="divide-y divide-(--border)">
            {pager.slice(visible).map((issue, index) => (
              <li
                key={`${issue.caseId}-${issue.message}-${index}`}
                className="flex items-start justify-between gap-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="type-label">
                    {issue.setName}
                    {issue.caseName && `, ${issue.caseName}`}
                  </p>
                  <p
                    className={`text-sm font-inter wrap-break-word ${issue.severity === "error" ? "text-(--error)" : "text-(--text-secondary)"}`}
                  >
                    {issue.message}
                  </p>
                </div>
                {issue.caseId && (
                  <Button size="sm" variant="secondary" onClick={() => open(issue)}>
                    Open
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <PaginationFooter
            {...pager.footerProps}
            total={visible.length}
            itemLabel={visible.length === 1 ? "problem" : "problems"}
          />
        </>
      )}
    </div>
  );
}

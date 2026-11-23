"use client";

import { SearchX } from "lucide-react";
import { Card, EmptyState, ErrorState, SkeletonList, SkeletonStats } from "@/components/ui";
import { ToolFetchError, describeToolError } from "@/lib/wca-tools/client";

/** Placeholder shaped like a result card while data loads. */
export function ToolLoading({ label = "Loading results" }: { label?: string }) {
  return (
    <Card variant="static" aria-busy="true">
      <span className="sr-only" role="status">
        {label}…
      </span>
      <SkeletonStats count={2} className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3 mb-4" />
      <SkeletonList rows={5} />
    </Card>
  );
}

interface ToolErrorProps {
  error: unknown;
  onRetry: () => void;
  /** e.g. the WCA ID that wasn't found. */
  subject?: string;
}

/** Explains a failed lookup; offers a retry when retrying could help. */
export function ToolError({ error, onRetry, subject }: ToolErrorProps) {
  const { title, description, retryable } = describeToolError(error, subject);
  const notFound = error instanceof ToolFetchError && error.code === "not_found";
  return (
    <Card variant="static">
      {notFound ? (
        <EmptyState icon={<SearchX aria-hidden />} title={title} description={description} />
      ) : (
        <ErrorState
          title={title}
          description={description}
          onRetry={retryable ? onRetry : undefined}
        />
      )}
    </Card>
  );
}

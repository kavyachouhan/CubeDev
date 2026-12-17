"use client";

import { useEffect } from "react";
import { TrainerShell } from "@/components/algorithm";
import { ButtonLink, Card, ErrorState } from "@/components/ui";
import { logger } from "@/lib/logger";

interface TrainerErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/** Shown when a trainer query fails, instead of a blank page. */
export default function TrainerError({ error, reset }: TrainerErrorProps) {
  useEffect(() => {
    logger.error("algorithm_trainer.page_failed", { error: error.message, digest: error.digest });
  }, [error]);

  return (
    <TrainerShell>
      <Card variant="static">
        <ErrorState
          size="page"
          title="The trainer couldn't load"
          description="Your progress is safe. Check your connection and try again."
          onRetry={reset}
          action={
            <ButtonLink variant="secondary" href="/cube-lab/timer">
              Go to Timer
            </ButtonLink>
          }
        />
      </Card>
    </TrainerShell>
  );
}

"use client";

import { ArrowRight, Check } from "lucide-react";
import { Button, Card } from "@/components/ui";
import type { PuzzleID } from "@/lib/cubing/events";
import { isNotationCompatibleWithPlayer } from "@/lib/notation-utils";
import CubeVisualizer3D from "../CubeVisualizer3D";
import AlgorithmAnswer from "./AlgorithmAnswer";
import type { PracticeItem } from "./usePracticeSession";

interface IntroCardProps {
  item: PracticeItem;
  onReady: () => void;
  onKnown: () => void;
  /** Set when "I already know this" can't be used now (it needs the server). */
  knownDisabledReason?: string;
}

/** First look at a new algorithm, before it is tested from memory. */
export default function IntroCard({ item, onReady, onKnown, knownDisabledReason }: IntroCardProps) {
  return (
    <Card variant="static" className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        {isNotationCompatibleWithPlayer(item.notation) && (
          <CubeVisualizer3D
            algorithm={item.notation}
            puzzle={item.puzzle as PuzzleID}
            showNotation={false}
            height="260px"
          />
        )}
        <div className="space-y-4">
          <AlgorithmAnswer item={item} />
          <p className="type-caption">
            Do it slowly on your cube a few times. Next you&apos;ll see the case and recall the
            algorithm yourself.
          </p>
        </div>
      </div>
      {knownDisabledReason && (
        <p id="known-disabled-reason" className="type-caption sm:text-right">
          {knownDisabledReason}
        </p>
      )}
      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
        <Button
          variant="secondary"
          onClick={onKnown}
          iconLeft={<Check aria-hidden className="w-4 h-4" />}
          disabled={Boolean(knownDisabledReason)}
          aria-describedby={knownDisabledReason ? "known-disabled-reason" : undefined}
        >
          I already know this
        </Button>
        <Button onClick={onReady} iconRight={<ArrowRight aria-hidden className="w-4 h-4" />}>
          Ready to try it
        </Button>
      </div>
    </Card>
  );
}

"use client";

import { Undo2 } from "lucide-react";
import { Alert, Button, ProgressBar, ProgressLabel } from "@/components/ui";
import type { PracticeMode } from "@/lib/algorithms/queue";
import { useTrainerActions } from "../useTrainerActions";
import { useIsOffline } from "@/components/offline/OfflineGate";
import IntroCard from "./IntroCard";
import RecallCard from "./RecallCard";
import SessionSummary from "./SessionSummary";
import { usePracticeSession, type PracticeItem } from "./usePracticeSession";

interface PracticeSessionProps {
  items: PracticeItem[];
  mode: PracticeMode;
}

export default function PracticeSession({ items, mode }: PracticeSessionProps) {
  const session = usePracticeSession(items, mode);
  const { markKnown } = useTrainerActions();
  const offline = useIsOffline();
  const { item, memory, card } = session;
  const done = session.total - session.remaining;

  const undoButton = session.canUndo && (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => void session.undo()}
      iconLeft={<Undo2 aria-hidden className="w-4 h-4" />}
    >
      Undo last answer
    </Button>
  );

  return (
    <div className="space-y-4 md:space-y-6">
      {session.failedNames.length > 0 && (
        <Alert tone="error" title="Some answers weren't saved">
          {session.failedNames.join(", ")} will stay on the previous schedule. You can keep going.
        </Alert>
      )}

      {session.finished || !item ? (
        <SessionSummary {...session.summary} saving={session.pending > 0} undo={undoButton} />
      ) : (
        <>
          <div>
            <ProgressLabel value={`${done} of ${session.total}`}>Done</ProgressLabel>
            <ProgressBar
              value={done}
              max={session.total}
              label={`${done} of ${session.total} algorithms done`}
            />
          </div>
          {card?.phase === "intro" || !memory ? (
            <IntroCard
              key={session.cardId}
              item={item}
              onReady={session.finishIntro}
              onKnown={() => {
                void markKnown([item.ref]);
                session.skip();
              }}
              knownDisabledReason={
                offline ? "Marking it as known will be available when you're back online." : undefined
              }
            />
          ) : (
            <RecallCard
              key={session.cardId}
              item={item}
              memory={memory}
              onAnswer={session.answer}
            />
          )}
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 min-h-9">
            {undoButton}
            {card?.phase === "recall" && (
              <span className="type-caption hidden sm:inline">
                Space shows the answer, 1–4 grade it
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

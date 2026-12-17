"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Eye } from "lucide-react";
import { Button, Card } from "@/components/ui";
import { anglePlayerAlg, randomAngle } from "@/lib/algorithms/angle";
import { localDay } from "@/lib/algorithms/day";
import { formatInterval, formatSeconds } from "@/lib/algorithms/format";
import { setupFor } from "@/lib/algorithms/setup";
import { previewIntervals, RATINGS, type MemoryState, type Rating } from "@/lib/algorithms/srs";
import { cx } from "@/lib/cx";
import type { PuzzleID } from "@/lib/cubing/events";
import { isTypingTarget } from "@/lib/dom/is-typing-target";
import { isNotationCompatibleWithPlayer } from "@/lib/notation-utils";
import CubeVisualizer3D from "../CubeVisualizer3D";
import AlgorithmAnswer from "./AlgorithmAnswer";
import type { PracticeItem } from "./usePracticeSession";

const GRADES: Record<Rating, { label: string; hint: string; className: string }> = {
  again: {
    label: "Again",
    hint: "Forgot it",
    className: "border-(--error)/30 bg-(--error)/10 text-(--error) hover:bg-(--error)/20",
  },
  hard: {
    label: "Hard",
    hint: "Got there slowly",
    className: "border-(--warning)/30 bg-(--warning)/10 text-(--warning) hover:bg-(--warning)/20",
  },
  good: {
    label: "Good",
    hint: "Remembered",
    className: "border-(--primary)/30 bg-(--primary)/10 text-(--primary) hover:bg-(--primary)/20",
  },
  easy: {
    label: "Easy",
    hint: "Instant",
    className: "border-(--success)/30 bg-(--success)/10 text-(--success) hover:bg-(--success)/20",
  },
};

interface RecallCardProps {
  item: PracticeItem;
  memory: MemoryState;
  /** `recallMs` is null when the answer was shown before the case was drawn. */
  onAnswer: (rating: Rating, recallMs: number | null) => void;
}

/**
 * See the case, recall the algorithm, check, grade. Mount with a fresh key per
 * card: the recall time runs from when the case is drawn to the reveal, and
 * the case is drawn at a new random angle.
 */
export default function RecallCard({ item, memory, onAnswer }: RecallCardProps) {
  /** When the case became visible; null until then. */
  const shownAt = useRef<number | null>(null);
  const graded = useRef(false);
  const [revealed, setRevealed] = useState(false);
  const [recallMs, setRecallMs] = useState<number | null>(null);
  const [showSetup, setShowSetup] = useState(false);
  // The user's own notation may not be drawable. Then the name is the question.
  const drawable = isNotationCompatibleWithPlayer(item.notation);
  const [angle] = useState(() => (drawable ? randomAngle(item.setSlug, item.puzzle) : null));
  const playerAlg = anglePlayerAlg(item.notation, angle);
  const setup = drawable ? setupFor(playerAlg) : null;

  // Without a cube the name is shown at once; with one, timing waits for it to load.
  useEffect(() => {
    if (!drawable) shownAt.current = performance.now();
  }, [drawable]);

  const caseShown = useCallback(() => {
    shownAt.current ??= performance.now();
  }, []);

  const reveal = useCallback(() => {
    if (revealed) return;
    setRevealed(true);
    setRecallMs(shownAt.current === null ? null : performance.now() - shownAt.current);
  }, [revealed]);

  // Two quick presses can arrive before the next card replaces this one.
  const grade = useCallback(
    (rating: Rating, ms: number | null) => {
      if (graded.current) return;
      graded.current = true;
      onAnswer(rating, ms);
    },
    [onAnswer],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingTarget(event)) return;
      if (!revealed) {
        // A focused button or link handles Space itself.
        const onControl =
          event.target instanceof Element && event.target.closest("button, a") !== null;
        if (event.code === "Space" && !onControl) {
          event.preventDefault();
          reveal();
        }
        return;
      }
      const rating = RATINGS[Number(event.key) - 1];
      if (rating) grade(rating, recallMs);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [grade, recallMs, revealed, reveal]);

  const previews = previewIntervals(memory, {
    now: Date.now(),
    day: localDay(new Date()),
    seed: item.key,
  });

  return (
    <Card variant="static" className="max-w-2xl mx-auto space-y-5">
      {drawable ? (
        <CubeVisualizer3D
          algorithm={playerAlg}
          puzzle={item.puzzle as PuzzleID}
          showControls={false}
          showNotationOnError={false}
          height="260px"
          onReady={caseShown}
        />
      ) : (
        <div className="text-center rounded-(--radius-panel) bg-(--surface-elevated) border border-(--border) p-8">
          <p className="type-overline">{item.setName}</p>
          <p className="type-section-title wrap-break-word">{item.name}</p>
        </div>
      )}

      {revealed ? (
        <>
          <AlgorithmAnswer item={item} auf={angle?.auf} />
          <div>
            <div className="flex items-baseline justify-between gap-3 mb-2">
              <h3 className="type-label">How did it go?</h3>
              {recallMs !== null && (
                <span className="type-caption">Recalled in {formatSeconds(recallMs)}</span>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {RATINGS.map((rating, index) => (
                <button
                  key={rating}
                  type="button"
                  onClick={() => grade(rating, recallMs)}
                  aria-keyshortcuts={String(index + 1)}
                  className={cx(
                    "min-h-16 px-2 py-2.5 rounded-(--radius-control) border text-center font-inter transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:outline-(--focus-ring) focus-visible:outline-offset-2",
                    GRADES[rating].className,
                  )}
                >
                  <span className="block text-sm font-semibold">{GRADES[rating].label}</span>
                  <span className="block text-xs text-(--text-secondary)">
                    {GRADES[rating].hint}
                  </span>
                  <span className="block text-xs font-medium mt-1 text-(--text-primary)">
                    {formatInterval(previews[rating])}
                  </span>
                </button>
              ))}
            </div>
            {!previews.good.scheduled && (
              <p className="type-caption mt-2">
                This one isn&apos;t due yet, so only Again changes its schedule.
              </p>
            )}
          </div>
        </>
      ) : (
        <div className="space-y-4 text-center">
          <div>
            <h2 className="type-card-title">
              {drawable ? "Which algorithm solves this?" : "Do you remember this one?"}
            </h2>
            <p className="type-caption mt-1">
              Recall the whole algorithm, or do it on your cube, then check.
            </p>
          </div>
          <Button
            size="lg"
            fullWidth
            onClick={reveal}
            iconLeft={<Eye aria-hidden className="w-4 h-4" />}
          >
            Show answer
          </Button>
          {setup &&
            (showSetup ? (
              <p className="type-caption">
                From solved:{" "}
                <span className="type-time text-(--text-primary) wrap-break-word">{setup}</span>
              </p>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => setShowSetup(true)}>
                Show moves to set this up
              </Button>
            ))}
        </div>
      )}
    </Card>
  );
}

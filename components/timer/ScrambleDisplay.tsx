"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { RotateCcw, ChevronRight, ChevronLeft } from "lucide-react";
import { cx } from "@/lib/cx";
import { CollapsibleCard, useCollapsed } from "@/components/ui/Card";
import { IconButton } from "@/components/ui/IconButton";
import { Badge } from "@/components/ui/Badge";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { MBLD_LIMITS, clampMbldCubes } from "@/lib/cubing/events";
import { isResizedSet, splitScrambles } from "@/lib/cubing/scramble";

interface ScrambleDisplayProps {
  /** One scramble, or one per line for Multi-Blind. Empty while generating. */
  scramble: string;
  /** Scramble history resets when this changes (the selected event). */
  resetKey?: string;
  onNewScramble: () => void;
  onPartialScrambleHover?: (partialScramble: string) => void;
  onActiveScrambleChange?: (scramble: string) => void;
  /** Shown when the scramble could not be generated. */
  error?: string | null;
  /** Multi-Blind cube counter; omit for other events. */
  mbld?: { cubes: number; onCubesChange: (cubes: number) => void };
  /** Lets the page's "previous scramble" shortcut reach this history. */
  registerShortcutHandler?: (
    shortcut: "prev_scramble",
    handler: (() => void) | null,
  ) => void;
}

/**
 * Scramble state: which scramble is shown, and which move is being previewed.
 *
 * Split out from the card so a layout can place the moves and the prev/next
 * controls wherever it likes while sharing one source of truth. Multi-Blind
 * scrambles are shown one cube per line; the selected cube drives the preview.
 */
export function useScramble({
  scramble,
  resetKey,
  onNewScramble,
  onPartialScrambleHover,
  onActiveScrambleChange,
  error = null,
  registerShortcutHandler,
}: ScrambleDisplayProps) {
  // Hovered/tapped move drives the partial scramble preview
  const [hoveredMoveIndex, setHoveredMoveIndex] = useState<number | null>(null);
  const [tappedMoveIndex, setTappedMoveIndex] = useState<number | null>(null);
  // Which cube's scramble the moves above belong to (Multi-Blind)
  const [activeLine, setActiveLine] = useState(0);

  // Scramble history management
  const [currentScramble, setCurrentScramble] = useState<string>(scramble);
  const [previousScramble, setPreviousScramble] = useState<string | null>(null);
  const [isAtCurrent, setIsAtCurrent] = useState<boolean>(true);

  // A new event starts a fresh history: "previous" must never be a
  // scramble for another puzzle.
  const [historyKey, setHistoryKey] = useState(resetKey);
  if (historyKey !== resetKey) {
    setHistoryKey(resetKey);
    setPreviousScramble(null);
    setIsAtCurrent(true);
    setCurrentScramble(scramble);
  }

  // Notify parent of initial active scramble on mount
  useEffect(() => {
    if (onActiveScrambleChange && scramble) {
      onActiveScrambleChange(scramble);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Handle scramble prop changes
  useEffect(() => {
    if (scramble === currentScramble) return;
    // An empty scramble is a new one being generated: show nothing, but keep
    // the history so it can be stepped back to.
    if (!scramble) {
      setCurrentScramble(scramble);
      return;
    }
    // A resized Multi-Blind set is the same attempt: update it in place
    // rather than pushing it into the history as a new scramble.
    if (isAtCurrent && isResizedSet(currentScramble, scramble)) {
      setCurrentScramble(scramble);
      onActiveScrambleChange?.(scramble);
      return;
    }
    if (isAtCurrent && currentScramble) {
      setPreviousScramble(currentScramble);
    }
    // While viewing the previous scramble, a new one means a solve just
    // completed with it; jump forward to the new one.
    setCurrentScramble(scramble);
    setIsAtCurrent(true);
    onActiveScrambleChange?.(scramble);
    if (!isAtCurrent) onPartialScrambleHover?.(scramble);
  }, [
    scramble,
    isAtCurrent,
    currentScramble,
    onActiveScrambleChange,
    onPartialScrambleHover,
  ]);

  const handlePrevious = () => {
    if (previousScramble) {
      setIsAtCurrent(false);
      onPartialScrambleHover?.(previousScramble);
      onActiveScrambleChange?.(previousScramble);
    }
  };

  const handleNext = () => {
    if (!isAtCurrent) {
      // Back to the current scramble
      setIsAtCurrent(true);
      onPartialScrambleHover?.(currentScramble);
      onActiveScrambleChange?.(currentScramble);
    } else {
      onNewScramble();
    }
  };

  // Alt+← (previous scramble) steps back through this history
  const handlePreviousRef = useRef(handlePrevious);
  handlePreviousRef.current = handlePrevious;
  useEffect(() => {
    if (!registerShortcutHandler) return;
    registerShortcutHandler("prev_scramble", () => handlePreviousRef.current());
    return () => registerShortcutHandler("prev_scramble", null);
  }, [registerShortcutHandler]);

  const displayScramble = isAtCurrent
    ? currentScramble
    : previousScramble || currentScramble;

  const lines = useMemo(() => splitScrambles(displayScramble), [displayScramble]);
  const isMulti = lines.length > 1;
  const lineIndex = Math.min(activeLine, Math.max(0, lines.length - 1));
  const activeScramble = lines[lineIndex] ?? "";

  const moves = useMemo(
    () => activeScramble.trim().split(/\s+/).filter(Boolean),
    [activeScramble],
  );

  // The whole scramble the preview shows when no move is hovered
  const restingPreview = isMulti ? activeScramble : displayScramble;

  const selectLine = (index: number) => {
    setActiveLine(index);
    setTappedMoveIndex(null);
    setHoveredMoveIndex(null);
    onPartialScrambleHover?.(lines[index] ?? "");
  };

  const handleMoveHover = (index: number, line = lineIndex) => {
    // Don't override tap state with hover on mobile
    if (tappedMoveIndex !== null) return;
    if (line !== lineIndex) setActiveLine(line);
    setHoveredMoveIndex(index);
    const lineMoves = (lines[line] ?? "").split(/\s+/).filter(Boolean);
    onPartialScrambleHover?.(lineMoves.slice(0, index + 1).join(" "));
  };

  const handleMoveLeave = () => {
    if (tappedMoveIndex !== null) return;
    setHoveredMoveIndex(null);
    onPartialScrambleHover?.(restingPreview);
  };

  const handleMoveTap = (
    index: number,
    e: React.MouseEvent | React.TouchEvent,
    line = lineIndex,
  ) => {
    // Never let a move tap reach the timer
    e.stopPropagation();
    const lineMoves = (lines[line] ?? "").split(/\s+/).filter(Boolean);

    if (line === lineIndex && tappedMoveIndex === index) {
      setTappedMoveIndex(null);
      setHoveredMoveIndex(null);
      onPartialScrambleHover?.(lines[line] ?? restingPreview);
    } else {
      setActiveLine(line);
      setTappedMoveIndex(index);
      setHoveredMoveIndex(null);
      onPartialScrambleHover?.(lineMoves.slice(0, index + 1).join(" "));
    }
  };

  const handleBackgroundInteraction = (
    e: React.MouseEvent | React.TouchEvent,
  ) => {
    // Never let a background tap reach the timer
    if (e.target === e.currentTarget && tappedMoveIndex !== null) {
      e.stopPropagation();
      setTappedMoveIndex(null);
      onPartialScrambleHover?.(restingPreview);
    }
  };

  // Reset hovered/tapped move on scramble change. A resized set keeps the
  // cube being previewed, unless that cube was the one removed.
  const lastDisplayRef = useRef(displayScramble);
  useEffect(() => {
    const resized = isResizedSet(lastDisplayRef.current, displayScramble);
    lastDisplayRef.current = displayScramble;
    if (resized) {
      const resizedLines = splitScrambles(displayScramble);
      if (activeLine < resizedLines.length) return;
      setActiveLine(resizedLines.length - 1);
      onPartialScrambleHover?.(resizedLines[resizedLines.length - 1]);
    } else {
      setActiveLine(0);
    }
    setTappedMoveIndex(null);
    setHoveredMoveIndex(null);
    // activeLine is read, not tracked: only a scramble change resets it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayScramble]);

  return {
    displayScramble,
    lines,
    isMulti,
    activeLine: lineIndex,
    moves,
    hoveredMoveIndex,
    tappedMoveIndex,
    hasPrevious: Boolean(previousScramble),
    isAtCurrent,
    isGenerating: !displayScramble && !error,
    error,
    handlePrevious,
    handleNext,
    handleMoveHover,
    handleMoveLeave,
    handleMoveTap,
    handleBackgroundInteraction,
    selectLine,
  };
}

export type ScrambleController = ReturnType<typeof useScramble>;

function MoveRow({
  controller,
  line,
  moveClassName,
  list = false,
}: {
  controller: ScrambleController;
  line: number;
  moveClassName?: string;
  /**
   * One row of a Multi-Blind list: left-aligned and tighter, so a set reads
   * as a list rather than a stack of centred paragraphs.
   */
  list?: boolean;
}) {
  const {
    lines,
    activeLine,
    hoveredMoveIndex,
    tappedMoveIndex,
    handleMoveHover,
    handleMoveLeave,
    handleMoveTap,
  } = controller;
  const moves = (lines[line] ?? "").split(/\s+/).filter(Boolean);
  const isActiveLine = line === activeLine;
  const hovered = isActiveLine ? hoveredMoveIndex : null;
  const tapped = isActiveLine ? tappedMoveIndex : null;

  return (
    <div
      className={cx(
        "flex flex-wrap items-center leading-relaxed",
        list ? "gap-x-1 gap-y-0.5 justify-start" : "gap-1.5 sm:gap-2 justify-center",
      )}
    >
      {moves.map((move, index) => {
        const isActive = hovered === index || tapped === index;
        const isBefore =
          (hovered !== null && index <= hovered) ||
          (tapped !== null && index <= tapped);

        return (
          <span
            key={index}
            className={cx(
              "type-time transition-[color,background-color,transform] duration-(--duration-base) cursor-pointer",
              "rounded-(--radius-badge) select-none",
              list ? "px-1 py-0.5" : "px-1.5 sm:px-2 py-0.5 sm:py-1",
              moveClassName ?? "text-base sm:text-lg",
              isActive
                ? "bg-(--primary) text-(--on-primary) scale-105 sm:scale-110"
                : isBefore
                  ? "text-(--primary) bg-(--surface) font-semibold"
                  : cx(
                      "hover:text-(--primary) hover:bg-(--surface) active:scale-95",
                      // In a list, the cube being previewed reads first
                      list && !isActiveLine
                        ? "text-(--text-secondary)"
                        : "text-(--text-primary)",
                    ),
            )}
            onMouseEnter={() => handleMoveHover(index, line)}
            onMouseLeave={handleMoveLeave}
            onClick={(e) => {
              handleMoveTap(index, e, line);
            }}
            onTouchEnd={(e) => {
              e.preventDefault();
              handleMoveTap(index, e, line);
            }}
            title="Hover or tap to preview scramble up to this move"
          >
            {move}
          </span>
        );
      })}
    </div>
  );
}

/** The scramble moves, without any card chrome. */
export function ScrambleBody({
  controller,
  className,
  moveClassName,
}: {
  controller: ScrambleController;
  /** Replaces the default panel surface. */
  className?: string;
  /** Replaces the default move sizing. */
  moveClassName?: string;
}) {
  const {
    displayScramble,
    lines,
    isMulti,
    activeLine,
    isGenerating,
    error,
    handleBackgroundInteraction,
    selectLine,
  } = controller;

  return (
    <div
      aria-label={`Scramble: ${displayScramble}`}
      aria-busy={isGenerating}
      className={
        className ??
        cx(
          "p-3 sm:p-4 bg-(--surface-elevated) rounded-(--radius-panel) border border-(--border)",
          // A Multi-Blind set can run to dozens of cubes: scroll, don't grow
          isMulti && "max-h-[min(60dvh,28rem)] overflow-y-auto overscroll-contain",
        )
      }
      onClick={handleBackgroundInteraction}
      onTouchEnd={handleBackgroundInteraction}
    >
      {error ? (
        <p role="alert" className="text-center text-sm text-(--error)">
          {error}. Use the refresh button to try again.
        </p>
      ) : isGenerating ? (
        <div
          role="status"
          className="flex flex-wrap gap-2 justify-center items-center"
        >
          <span className="sr-only">Generating scramble…</span>
          {Array.from({ length: 8 }, (_, i) => (
            <span
              key={i}
              aria-hidden
              className="h-6 w-8 animate-pulse rounded-(--radius-badge) bg-(--surface)"
            />
          ))}
        </div>
      ) : isMulti ? (
        <ol className="divide-y divide-(--border)">
          {lines.map((_, line) => (
            <li
              key={line}
              className="flex items-start gap-2 sm:gap-3 py-2 first:pt-0 last:pb-0"
            >
              <button
                type="button"
                className={cx(
                  "type-time shrink-0 w-8 h-7 flex items-center justify-center rounded-(--radius-badge) text-xs sm:text-sm",
                  "transition-colors duration-(--duration-fast)",
                  line === activeLine
                    ? "bg-(--primary) text-(--on-primary)"
                    : "bg-(--surface) text-(--text-secondary) hover:text-(--primary)",
                )}
                aria-label={`Preview cube ${line + 1}`}
                aria-pressed={line === activeLine}
                onClick={(e) => {
                  e.stopPropagation();
                  selectLine(line);
                }}
                onTouchStart={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
              >
                {line + 1}
              </button>
              <div className="flex-1 min-w-0">
                <MoveRow
                  controller={controller}
                  line={line}
                  list
                  moveClassName="text-sm sm:text-base"
                />
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <MoveRow controller={controller} line={0} moveClassName={moveClassName} />
      )}
    </div>
  );
}

/** Previous / new scramble buttons. */
export function ScrambleNavActions({
  controller,
  size = "sm",
}: {
  controller: ScrambleController;
  size?: "sm" | "md";
}) {
  const { hasPrevious, isAtCurrent, handlePrevious, handleNext } = controller;

  return (
    <>
      <IconButton
        size={size}
        aria-label="Previous scramble"
        icon={<ChevronLeft />}
        onClick={handlePrevious}
        disabled={!hasPrevious}
      />
      <IconButton
        size={size}
        aria-label={isAtCurrent ? "New scramble" : "Back to current scramble"}
        icon={isAtCurrent ? <RotateCcw /> : <ChevronRight />}
        onClick={handleNext}
      />
    </>
  );
}

/**
 * Multi-Blind cube counter: how many scrambles to generate for the attempt
 * (at least 2, WCA Regulation H1a). Changing it generates a new set.
 */
export function MbldCubeCounter({
  cubes,
  onCubesChange,
  generated,
  size = "sm",
}: {
  cubes: number;
  onCubesChange: (cubes: number) => void;
  /**
   * Scrambles currently generated. Only surfaced while it lags the count,
   * i.e. while a new set is being generated; otherwise it repeats the count.
   */
  generated?: number;
  size?: "sm" | "md";
}) {
  const isGenerating = generated !== undefined && generated !== cubes;

  return (
    <div
      className="flex items-center gap-2"
      onTouchStart={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <NumberStepper
        size={size}
        aria-label="Number of cubes"
        value={cubes}
        onChange={(next) => onCubesChange(clampMbldCubes(next))}
        min={MBLD_LIMITS.min}
        max={MBLD_LIMITS.max}
        suffix="cubes"
      />
      {isGenerating && (
        <Badge tone="neutral" size="sm" shape="pill">
          <span role="status">Generating…</span>
        </Badge>
      )}
    </div>
  );
}

export default function ScrambleDisplay(props: ScrambleDisplayProps) {
  const { open: isExpanded, onOpenChange: setIsExpanded } = useCollapsed(
    "cubelab-scramble-display-expanded",
    true,
  );
  const controller = useScramble(props);

  return (
    <CollapsibleCard
      title="Scramble"
      open={isExpanded}
      onOpenChange={setIsExpanded}
      actions={<ScrambleNavActions controller={controller} />}
    >
      {props.mbld && (
        <div className="mb-3 flex justify-center">
          <MbldCubeCounter
            cubes={props.mbld.cubes}
            onCubesChange={props.mbld.onCubesChange}
            generated={
              controller.isAtCurrent && !controller.error
                ? controller.lines.length
                : undefined
            }
          />
        </div>
      )}
      <ScrambleBody controller={controller} />
    </CollapsibleCard>
  );
}

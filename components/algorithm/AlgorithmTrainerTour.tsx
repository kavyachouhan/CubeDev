"use client";

import { useEffect } from "react";
import { BookOpen, HelpCircle, Library, Play, SlidersHorizontal, Sparkles } from "lucide-react";
import ProductTour, { useTour, type TourStep } from "@/components/ProductTour";
import { Button } from "@/components/ui";

// Bumped with the redesign, so people who saw the old tour see this one once.
const TOUR_ID = "algorithm-trainer-tour-v2";

const STEPS: TourStep[] = [
  {
    target: "[data-tour='recommendation']",
    title: "START HERE",
    content:
      "This is always the best next step, worked out from what you know and what you're about to forget.",
    placement: "bottom",
    icon: <Sparkles className="w-5 h-5" />,
  },
  {
    target: "[data-tour='practice-modes']",
    title: "THREE KINDS OF PRACTICE",
    content:
      "Review what's due, learn something new, or fix the ones you keep missing. Each has its own algorithms.",
    placement: "top",
    icon: <Play className="w-5 h-5" />,
  },
  {
    target: "[data-tour='focus']",
    title: "YOUR FOCUS",
    content:
      "New algorithms come from one set at a time, most useful first. Change it whenever you like.",
    placement: "top",
    icon: <BookOpen className="w-5 h-5" />,
  },
  {
    target: "[data-tour='daily-limits']",
    title: "YOUR PACE",
    content: "Choose how many new algorithms and reviews you want each day.",
    placement: "bottom",
    icon: <SlidersHorizontal className="w-5 h-5" />,
  },
  {
    target: "[data-tour='trainer-sections']",
    title: "LIBRARY AND PROGRESS",
    content:
      "Already know some algorithms? Mark them in the Library. Progress shows what's slipping and what's coming up.",
    placement: "bottom",
    icon: <Library className="w-5 h-5" />,
  },
];

export default function AlgorithmTrainerTour() {
  const { isOpen, hasCompletedTour, startTour, closeTour, completeTour } = useTour(TOUR_ID);

  useEffect(() => {
    if (hasCompletedTour) return;
    const timer = setTimeout(startTour, 500);
    return () => clearTimeout(timer);
  }, [hasCompletedTour, startTour]);

  return (
    <>
      <ProductTour
        steps={STEPS}
        isOpen={isOpen}
        onClose={closeTour}
        onComplete={completeTour}
        tourId={TOUR_ID}
      />
      {hasCompletedTour && !isOpen && (
        // Floating on desktop. On a phone it would cover the cards, so it ends the page.
        <div className="flex justify-center sm:fixed sm:bottom-4 sm:right-4 sm:z-(--z-sticky)">
          <Button
            variant="secondary"
            size="sm"
            onClick={startTour}
            iconLeft={<HelpCircle aria-hidden className="w-4 h-4" />}
          >
            <span className="sm:hidden">How this works</span>
            <span className="hidden sm:inline">Help</span>
          </Button>
        </div>
      )}
    </>
  );
}

"use client";

import { MessageSquare, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { CalloutCard } from "@/components/ui/CalloutCard";
import { IconButton } from "@/components/ui/IconButton";

interface FeedbackPromptCardProps {
  title: string;
  description?: string;
  onAccept: () => void;
  onDismiss: () => void;
}

/**
 * Non-modal invitation to give feedback, built on CalloutCard (the standard
 * "here is your next step" surface). It never takes focus or locks scroll.
 * It floats at the bottom: full width above the safe area on a phone,
 * bottom-left on desktop (away from toasts and the page help buttons), on
 * the sticky layer so every overlay and toast stacks above it.
 */
export function FeedbackPromptCard({ title, description, onAccept, onDismiss }: FeedbackPromptCardProps) {
  return (
    <section
      aria-label="Feedback request"
      aria-live="polite"
      data-testid="feedback-prompt"
      className="fixed z-(--z-sticky) inset-x-0 bottom-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:inset-x-auto sm:left-4 sm:bottom-4 sm:px-0 sm:pb-0 sm:w-md pointer-events-none"
    >
      <CalloutCard
        tone="primary"
        icon={<MessageSquare />}
        title={title}
        description={description}
        className="pointer-events-auto shadow-lg animate-toast-in bg-(--surface-elevated)!"
        adornment={<IconButton size="sm" aria-label="Dismiss feedback request" icon={<X />} onClick={onDismiss} />}
      >
        {/* Below the text at every width: the card is too narrow for a
            side-by-side action row. */}
        <div className="flex gap-2 mt-4 sm:justify-end">
          <Button variant="ghost" className="flex-1 sm:flex-none" onClick={onDismiss}>
            Maybe later
          </Button>
          <Button className="flex-1 sm:flex-none" onClick={onAccept}>
            Give feedback
          </Button>
        </div>
      </CalloutCard>
    </section>
  );
}

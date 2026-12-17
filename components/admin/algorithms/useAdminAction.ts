"use client";

import { useCallback } from "react";
import { useToast } from "@/components/ui";
import { logger } from "@/lib/logger";

/**
 * Runs a catalogue change and tells the admin how it went. Resolves to whether
 * it worked, so a dialog can stay open with its text when it didn't.
 */
export function useAdminAction() {
  const toast = useToast();
  return useCallback(
    async (event: string, success: string, action: () => Promise<unknown>) => {
      try {
        await action();
        toast.success(success);
        return true;
      } catch (error) {
        logger.error(`admin_algorithms.${event}_failed`, { error: String(error) });
        toast.error("That didn't save. Check your connection and try again.");
        return false;
      }
    },
    [toast],
  );
}

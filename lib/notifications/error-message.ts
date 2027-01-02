import { ConvexError } from "convex/values";

/** The server's own message when it was written for the user, else `fallback`. */
export function notificationErrorMessage(error: unknown, fallback: string): string {
  return error instanceof ConvexError && typeof error.data === "string" ? error.data : fallback;
}

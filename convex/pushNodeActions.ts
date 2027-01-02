"use node";

import { createHash } from "node:crypto";
import { v, type Infer } from "convex/values";
import webpush from "web-push";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { convexConfig } from "./config";
import type { pushOutcomeValidator } from "./notificationDelivery";
import { CLICK_PARAM } from "../lib/notifications/types";
import { logger } from "../lib/logger";

/*
 * Sends web push. Node only because `web-push` needs it: every decision about
 * who gets what is made in mutations (notificationDispatch, notificationDelivery).
 */

const ICON = "/icons/icon-192.png";
const CONCURRENCY = 10;
const REQUEST_TIMEOUT_MS = 10_000;
/** Push services ignore lifetimes above four weeks; ours are far shorter. */
const MIN_TTL_SECONDS = 60;

interface Device {
  subscriptionId: Id<"pushSubscriptions">;
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

interface Job {
  notificationId: Id<"notifications">;
  kind: string;
  dedupeKey: string;
  title: string;
  body: string;
  url: string;
  action: string | null;
  expiresAt: number;
  devices: Device[];
}

interface DeviceResult {
  subscriptionId: Id<"pushSubscriptions">;
  outcome: Infer<typeof pushOutcomeValidator>;
  error?: string;
}

/** The page to open, marked so the app can record the click. */
function trackedUrl(url: string, notificationId: string): string {
  const [beforeHash, hash] = url.split("#", 2);
  const separator = beforeHash.includes("?") ? "&" : "?";
  return `${beforeHash}${separator}${CLICK_PARAM}=${notificationId}${hash === undefined ? "" : `#${hash}`}`;
}

/**
 * Identifies a notification to the push service and the browser, so a retry
 * replaces the first copy instead of showing beside it. Topics allow 32
 * URL-safe characters.
 */
function topicFor(dedupeKey: string): string {
  return createHash("sha256").update(dedupeKey).digest("base64url").slice(0, 32);
}

async function send(job: Job, device: Device): Promise<DeviceResult> {
  const { subscriptionId } = device;
  try {
    await webpush.sendNotification(
      { endpoint: device.endpoint, keys: device.keys },
      JSON.stringify({
        title: job.title,
        body: job.body,
        icon: ICON,
        badge: ICON,
        tag: job.dedupeKey,
        url: trackedUrl(job.url, job.notificationId),
        action: job.action ?? undefined,
      }),
      {
        TTL: Math.max(MIN_TTL_SECONDS, Math.floor((job.expiresAt - Date.now()) / 1000)),
        urgency: "normal",
        topic: topicFor(job.dedupeKey),
        timeout: REQUEST_TIMEOUT_MS,
      },
    );
    return { subscriptionId, outcome: "sent" };
  } catch (error) {
    const status =
      typeof error === "object" && error !== null && "statusCode" in error
        ? Number(error.statusCode)
        : null;
    if (status === 404 || status === 410) {
      return { subscriptionId, outcome: "gone", error: "The device unsubscribed" };
    }
    // No status means the request never got an answer.
    const temporary = status === null || status === 429 || status >= 500;
    return {
      subscriptionId,
      outcome: temporary ? "retry" : "rejected",
      error: status === null ? "Couldn't reach the push service" : `Push service answered ${status}`,
    };
  }
}

/** Runs `task` over `items`, a few at a time. */
async function mapLimited<T, R>(items: T[], task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
  return results;
}

/** Pushes notifications to all their devices and records the results. */
export const deliver = internalAction({
  args: { notificationIds: v.array(v.id("notifications")) },
  handler: async (ctx, { notificationIds }) => {
    const jobs: Job[] = await ctx.runMutation(internal.notificationDelivery.claim, {
      notificationIds,
    });
    if (jobs.length === 0) return;

    const { vapidPublicKey, vapidPrivateKey, vapidSubject } = convexConfig;
    const configured = Boolean(vapidPublicKey && vapidPrivateKey && vapidSubject);
    if (vapidPublicKey && vapidPrivateKey && vapidSubject) {
      webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
    } else {
      logger.error("notifications.vapid_missing", { notifications: jobs.length });
    }

    const pairs = jobs.flatMap((job) => job.devices.map((device) => ({ job, device })));
    const outcomes = await mapLimited(pairs, ({ job, device }) =>
      configured
        ? send(job, device)
        : Promise.resolve<DeviceResult>({
            subscriptionId: device.subscriptionId,
            outcome: "unconfigured",
            error: "Push is not configured",
          }),
    );

    await ctx.runMutation(internal.notificationDelivery.record, {
      results: jobs.map((job) => ({
        notificationId: job.notificationId,
        devices: outcomes.filter((_, i) => pairs[i].job === job),
      })),
    });

    const failed = outcomes.filter((o) => o.outcome !== "sent");
    if (failed.length > 0) {
      logger.warn("notifications.push_failed", {
        sent: outcomes.length - failed.length,
        failed: failed.map(({ subscriptionId, outcome, error }) => ({
          subscriptionId,
          outcome,
          error,
        })),
      });
    }
  },
});

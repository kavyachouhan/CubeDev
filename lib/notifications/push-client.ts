/**
 * Push notifications on this browser: permission, subscription and the few
 * things remembered here rather than in the account. Browser only.
 */

import { isIosSafari, isStandalone } from "../pwa/install";

const SW_URL = "/sw.js";
/** Set when the user turned push off on this device, so nothing turns it back on. */
const OFF_KEY = "cubedev-push-off";
const PROMPT_DISMISSED_KEY = "cubedev-push-prompt-dismissed";
export const PUSH_CHANGED_EVENT = "cubedev-push-changed";

/** `needs-install`: iPhone and iPad only allow push in the installed app. */
export type PushSupport = "supported" | "needs-install" | "unsupported";

export function pushSupport(): PushSupport {
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) {
    return "supported";
  }
  return isIosSafari() && !isStandalone() ? "needs-install" : "unsupported";
}

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    // Storage blocked: behave as if nothing was remembered.
    return false;
  }
}

function writeFlag(key: string, on: boolean) {
  try {
    if (on) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
  } catch {
    // Storage blocked: the choice lasts until the page closes.
  }
}

export const isPushOffHere = () => readFlag(OFF_KEY);
export const setPushOffHere = (off: boolean) => writeFlag(OFF_KEY, off);
export const isPromptDismissed = () => readFlag(PROMPT_DISMISSED_KEY);
export const dismissPrompt = () => writeFlag(PROMPT_DISMISSED_KEY, true);

export function deviceTimeZone(): string | undefined {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
}

export function deviceName(userAgent: string): string {
  if (/iPhone/.test(userAgent)) return "iPhone";
  if (/iPad/.test(userAgent)) return "iPad";
  if (/Android/.test(userAgent)) return /Mobile/.test(userAgent) ? "Android phone" : "Android tablet";
  // Edge also says Chrome, and Chrome also says Safari.
  if (/Edg/.test(userAgent)) return "Edge";
  if (/Chrome/.test(userAgent)) return "Chrome";
  if (/Firefox/.test(userAgent)) return "Firefox";
  if (/Safari/.test(userAgent)) return "Safari";
  return "Unknown device";
}

function toKeyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function sameKey(subscription: PushSubscription, key: Uint8Array): boolean {
  const current = subscription.options.applicationServerKey;
  // Browsers that don't report the key get the benefit of the doubt.
  if (!current) return true;
  const bytes = new Uint8Array(current);
  return bytes.length === key.length && bytes.every((byte, i) => byte === key[i]);
}

/** This browser's subscription, without waiting for a worker that isn't there. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== "supported") return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** Subscribes this browser, replacing a subscription made for an older server key. */
export async function subscribeBrowser(vapidPublicKey: string): Promise<PushSubscription> {
  await navigator.serviceWorker.register(SW_URL, { scope: "/", updateViaCache: "none" });
  const { pushManager } = await navigator.serviceWorker.ready;
  const key = toKeyBytes(vapidPublicKey);
  const existing = await pushManager.getSubscription();
  if (existing && sameKey(existing, key)) return existing;
  await existing?.unsubscribe();
  return await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

/** What the server stores about a subscription. */
export function describeSubscription(subscription: PushSubscription) {
  const keys = subscription.toJSON().keys;
  if (!keys?.p256dh || !keys.auth) throw new Error("The subscription has no keys");
  return {
    endpoint: subscription.endpoint,
    keys: { p256dh: keys.p256dh, auth: keys.auth },
    userAgent: navigator.userAgent,
    deviceName: deviceName(navigator.userAgent),
    timeZone: deviceTimeZone(),
  };
}

/**
 * Ends this browser's subscription and returns its address. Even if the server
 * is never told, its next push is answered "gone" and it drops the device.
 */
export async function unsubscribeBrowser(): Promise<string | null> {
  const subscription = await currentSubscription();
  if (!subscription) return null;
  const { endpoint } = subscription;
  await subscription.unsubscribe();
  return endpoint;
}

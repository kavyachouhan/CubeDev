import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { parseDeviceSettings } from "@/lib/notifications/device-settings";
import { deviceName } from "@/lib/notifications/push-client";

describe("settings kept in the browser by earlier versions", () => {
  it("reads the values that are valid", () => {
    expect(
      parseDeviceSettings(
        JSON.stringify({
          enabled: true,
          algorithmReminders: false,
          coaching: { dailyPracticeTime: "08:30", streakAlerts: false, weeklySummary: "yes" },
        }),
      ),
    ).toEqual({ time: "08:30", categories: { algorithms: false, streak: false } });
  });

  it("ignores missing, damaged or empty data", () => {
    for (const stored of [null, "", "{", "null", "[]", '{"showPrompt":false}', '{"coaching":5}']) {
      expect(parseDeviceSettings(stored)).toBeNull();
    }
    expect(
      parseDeviceSettings('{"coaching":{"dailyPracticeTime":"8pm","streakAlerts":true}}'),
    ).toEqual({ time: undefined, categories: { streak: true } });
  });
});

describe("deviceName", () => {
  it("tells browsers apart that mention each other", () => {
    const chrome = "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/130.0 Safari/537.36";
    expect(deviceName(chrome)).toBe("Chrome");
    expect(deviceName(`${chrome} Edg/130.0`)).toBe("Edge");
    expect(deviceName("Mozilla/5.0 (Linux; Android 15) Chrome/130.0 Mobile Safari/537.36")).toBe(
      "Android phone",
    );
  });
});

describe("service worker push", () => {
  type Handler = (event: Record<string, unknown>) => void;

  function loadWorker() {
    const handlers: Record<string, Handler> = {};
    const showNotification = vi.fn().mockResolvedValue(undefined);
    const openWindow = vi.fn().mockResolvedValue(undefined);
    const context = vm.createContext({
      self: {
        addEventListener: (type: string, fn: Handler) => (handlers[type] = fn),
        location: { origin: "https://cubedev.xyz" },
        registration: { showNotification },
      },
      clients: { matchAll: async () => [], openWindow },
      URL,
      Response,
      caches: {},
      setTimeout,
    });
    vm.runInContext(
      readFileSync(path.join(process.cwd(), "lib", "pwa", "service-worker.js"), "utf8"),
      context,
    );
    const fire = async (type: string, event: Record<string, unknown>) => {
      let work: unknown;
      handlers[type]({ ...event, waitUntil: (promise: unknown) => (work = promise) });
      await work;
    };
    return { fire, showNotification, openWindow };
  }

  it("shows the message with its own button, tag and link", async () => {
    const { fire, showNotification } = loadWorker();
    const message = {
      title: "New trainer",
      body: "Try it",
      tag: "broadcast:1",
      url: "/cube-lab/timer?nid=1",
      action: "Open",
    };
    await fire("push", { data: { json: () => message, text: () => "" } });
    const [title, options] = showNotification.mock.calls[0];
    expect(title).toBe("New trainer");
    expect(options).toMatchObject({ body: "Try it", tag: "broadcast:1" });
    expect(options.data.url).toBe("/cube-lab/timer?nid=1");
    expect(options.actions[0].title).toBe("Open");
  });

  it("doesn't claim algorithms are due when a push has no content", async () => {
    const { fire, showNotification } = loadWorker();
    await fire("push", {});
    expect(JSON.stringify(showNotification.mock.calls[0])).not.toMatch(/algorithm/i);
  });

  it("opens the link, except when dismissed", async () => {
    const { fire, openWindow } = loadWorker();
    const notification = { close: () => {}, data: { url: "/cube-lab/coach?nid=2" } };
    await fire("notificationclick", { notification, action: "dismiss" });
    expect(openWindow).not.toHaveBeenCalled();
    await fire("notificationclick", { notification, action: "open" });
    expect(openWindow).toHaveBeenCalledWith("/cube-lab/coach?nid=2");
  });
});

import { describe, expect, it } from "vitest";
import { describeSync, opName } from "@/lib/offline/describe-sync";
import type { SyncStatus } from "@/lib/offline/sync-engine";

const usual = { offline: false, sessionEnded: false, storageReady: true };
function state(status: SyncStatus, pending = 0, failed = 0, connected = true) {
  return {
    status,
    connected,
    summary: { pending, failed, inflight: 0, oldestCreatedAt: null },
  };
}

describe("describeSync", () => {
  it("says nothing when all is well, or while a page is still connecting", () => {
    expect(describeSync(state("synced"), usual).visible).toBe(false);
    expect(describeSync(state("synced", 0, 0, false), usual).visible).toBe(false);
    expect(describeSync(state("offline", 2, 0, false), usual).visible).toBe(false);
  });

  it("counts what is waiting offline", () => {
    const offline = { ...usual, offline: true };
    expect(describeSync(state("synced", 0, 0, false), offline).short).toBe("Offline");
    const waiting = describeSync(state("offline", 2, 0, false), offline);
    expect(waiting.short).toBe("Offline · 2");
    expect(waiting.sentence).toContain("2 changes are saved on this device");
  });

  it("doesn't promise to save when this browser can't", () => {
    const view = describeSync(state("synced", 0, 0, false), {
      offline: true,
      sessionEnded: false,
      storageReady: false,
    });
    expect(view.sentence).toContain("can't save");
  });

  it("asks for a sign-in only once the session has really ended", () => {
    expect(describeSync(state("needs-auth", 3), usual).visible).toBe(false);
    expect(describeSync(state("needs-auth", 3), { ...usual, sessionEnded: true }).short).toBe(
      "Sign in to sync",
    );
  });

  it("reports failures, retries and uploads", () => {
    expect(describeSync(state("synced", 0, 1), usual)).toMatchObject({
      tone: "danger",
      short: "1 not synced",
    });
    expect(describeSync(state("retrying", 1), usual).sentence).toContain("1 change is safe");
    expect(describeSync(state("syncing", 4), usual).short).toBe("Syncing 4");
  });
});

describe("opName", () => {
  it("names practice as practice, not as a deleted solve", () => {
    expect(opName("trainer.review")).toBe("Practice answer");
    expect(opName("delete")).toBe("Deleted solve");
  });
});

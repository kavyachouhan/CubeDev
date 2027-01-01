import { describe, expect, it } from "vitest";
import { userDataKeys } from "@/lib/offline/device-data";

describe("userDataKeys", () => {
  const keys = [
    "cubelab-timer-cache-user1-history",
    "cubelab-timer-cache-user1-sessions",
    "cubelab-timer-cache-user2-history",
    "cubelab_stats_cache_user1",
    "cubelab_stats_cache_user2",
    "cubedev_coach_profile_user1",
    "cubedev_coach_profile_user12",
    "cubedev-theme-preferences",
    "cubelab-selected-event",
  ];

  it("selects only the signed-out user's cached data", () => {
    expect(userDataKeys(keys, "user1")).toEqual([
      "cubelab-timer-cache-user1-history",
      "cubelab-timer-cache-user1-sessions",
      "cubelab_stats_cache_user1",
      "cubedev_coach_profile_user1",
    ]);
  });

  it("keeps device preferences that belong to no account", () => {
    const selected = userDataKeys(keys, "user2");
    expect(selected).not.toContain("cubedev-theme-preferences");
    expect(selected).not.toContain("cubelab-selected-event");
    expect(selected).not.toContain("cubedev_coach_profile_user12");
  });
});

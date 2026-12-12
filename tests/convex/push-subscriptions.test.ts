import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import { asUser, makeConvex, seedPair } from "../setup/convex";

describe("push subscriptions", () => {
  it("save/remove require ownership", async () => {
    const t = makeConvex();
    const { userAId, userBId } = await seedPair(t);
    const endpoint = "https://push.example/sub-a";
    await asUser(t, userAId).mutation(api.pushNotifications.saveSubscription, {
      userId: userAId,
      endpoint,
      keys: { p256dh: "p", auth: "a" },
    });
    await expect(
      asUser(t, userBId).mutation(api.pushNotifications.removeSubscription, {
        endpoint,
      }),
    ).rejects.toThrow(/Not authorized/);
  });
});

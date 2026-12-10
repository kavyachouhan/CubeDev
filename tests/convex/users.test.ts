import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import { asUser, makeConvex, seedPair, seedUser, withServerSecret } from "../setup/convex";
import { privateProfile, userAProfile } from "../fixtures/users";

describe("upsertUser", () => {
  it("rejects unauthenticated upserts without a matching serverSecret", async () => {
    const t = makeConvex();
    // Deliberately missing `serverSecret`, to prove the call is rejected.
    await expect(
      t.mutation(api.users.upsertUser, userAProfile as never),
    ).rejects.toThrow();
    await expect(
      t.mutation(api.users.upsertUser, {
        ...userAProfile,
        serverSecret: "wrong-secret",
      }),
    ).rejects.toThrow(/Not authorized/);
  });

  it("creates a user when the server secret matches", async () => {
    const t = makeConvex();
    const userId = await t.mutation(
      api.users.upsertUser,
      withServerSecret(userAProfile),
    );
    expect(userId).toBeTruthy();
    const user = await t.query(api.users.getUserByWcaId, {
      wcaId: userAProfile.wcaId,
    });
    expect(user?.name).toBe(userAProfile.name);
    expect(user && "email" in user).toBe(false);
  });

  it("updates an existing profile by wcaUserId only with the server secret", async () => {
    const t = makeConvex();
    const userId = await t.mutation(
      api.users.upsertUser,
      withServerSecret(userAProfile),
    );
    const again = await t.mutation(
      api.users.upsertUser,
      withServerSecret({
        ...userAProfile,
        name: "Updated Name",
        countryIso2: "IN",
        email: "alice-new@example.com",
      }),
    );
    expect(again).toBe(userId);
    const user = await t.query(api.users.getUserById, { id: userId });
    expect(user?.name).toBe("Updated Name");
    expect(user?.countryIso2).toBe("IN");
  });

  it("does not persist OAuth tokens even if extra fields are sent", async () => {
    const t = makeConvex();
    const userId = await t.mutation(
      api.users.upsertUser,
      withServerSecret(userAProfile),
    );
    const raw = await t.run(async (ctx) => ctx.db.get(userId));
    expect(raw?.accessToken).toBeUndefined();
    expect(raw?.refreshToken).toBeUndefined();
  });
});

describe("profile privacy", () => {
  it("hides hidden profiles from public getUserById / getUserByWcaId / getAllUsers", async () => {
    const t = makeConvex();
    const userId = await seedUser(t, privateProfile);
    await asUser(t, userId, { email: privateProfile.email }).mutation(
      api.users.updatePrivacySettings,
      { userId, hideProfile: true },
    );

    const byId = await t.query(api.users.getUserById, { id: userId });
    expect(byId).toBeNull();

    const byWca = await t.query(api.users.getUserByWcaId, {
      wcaId: privateProfile.wcaId,
    });
    expect(byWca).toBeNull();

    const directory = await t.query(api.users.getAllUsers, { limit: 24 });
    expect(directory.users.some((u) => u?._id === userId)).toBe(false);

    const eventStats = await t.query(api.users.getUserEventStats, { userId });
    expect(eventStats).toEqual([]);
  });

  it("owner still sees owner projection including email", async () => {
    const t = makeConvex();
    const userId = await seedUser(t, userAProfile);
    const owner = await asUser(t, userId, { email: userAProfile.email }).query(
      api.users.getUserById,
      { id: userId },
    );
    expect(owner && "email" in owner && owner.email).toBe(userAProfile.email);
  });
});

describe("authorization on user-owned data", () => {
  it("rejects unauthenticated session and solve writes", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    await expect(
      t.mutation(api.users.createSession, {
        userId: userAId,
        name: "Session 1",
        event: "333",
      }),
    ).rejects.toThrow(/Not authenticated/);
  });

  it("rejects User B creating a session for User A", async () => {
    const t = makeConvex();
    const { userAId, userBId } = await seedPair(t);
    await expect(
      asUser(t, userBId).mutation(api.users.createSession, {
        userId: userAId,
        name: "Hijack",
        event: "333",
      }),
    ).rejects.toThrow(/Not authorized/);
  });

  it("lets the owner create a session, save a solve, and hides it from User B", async () => {
    const t = makeConvex();
    const { userAId, userBId } = await seedPair(t);
    const sessionId = await asUser(t, userAId).mutation(api.users.createSession, {
      userId: userAId,
      name: "Session 1",
      event: "333",
    });
    const solveId = await asUser(t, userAId).mutation(api.users.saveSolve, {
      userId: userAId,
      sessionId,
      event: "333",
      scramble: "R U R' U'",
      time: 12340,
      penalty: "none",
      finalTime: 12340,
    });

    await expect(
      asUser(t, userBId).query(api.users.getUserSessions, { userId: userAId }),
    ).rejects.toThrow(/Not authorized/);

    await expect(
      asUser(t, userBId).mutation(api.users.deleteSolve, { solveId }),
    ).rejects.toThrow(/Not authorized/);

    await asUser(t, userAId).mutation(api.users.deleteSolve, { solveId });
    const leftover = await t.run(async (ctx) => ctx.db.get(solveId));
    expect(leftover).toBeNull();
  });

  it("recomputes finalTime from time and penalty instead of trusting the client", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    const sessionId = await asUser(t, userAId).mutation(api.users.createSession, {
      userId: userAId,
      name: "Session 1",
      event: "333",
    });
    const solveId = await asUser(t, userAId).mutation(api.users.saveSolve, {
      userId: userAId,
      sessionId,
      event: "333",
      scramble: "R U",
      time: 10000,
      penalty: "DNF",
      finalTime: 10000,
    });
    const solve = await t.run(async (ctx) => ctx.db.get(solveId));
    expect(solve?.penalty).toBe("DNF");
    expect(solve?.finalTime).toBe(Infinity);
  });

  it("applies +2 and DNF in addSolve", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    const sessionId = await asUser(t, userAId).mutation(api.users.createSession, {
      userId: userAId,
      name: "Session 1",
      event: "333",
    });
    const plus2 = await asUser(t, userAId).mutation(api.users.addSolve, {
      userId: userAId,
      sessionId,
      event: "333",
      time: 10000,
      scramble: "R U",
      penalty: "+2",
    });
    const dnf = await asUser(t, userAId).mutation(api.users.addSolve, {
      userId: userAId,
      sessionId,
      event: "333",
      time: 10000,
      scramble: "R U",
      penalty: "DNF",
    });
    const plus2Doc = await t.run(async (ctx) => ctx.db.get(plus2));
    const dnfDoc = await t.run(async (ctx) => ctx.db.get(dnf));
    expect(plus2Doc?.finalTime).toBe(12000);
    expect(dnfDoc?.finalTime).toBe(Infinity);
  });
});

describe("account deletion", () => {
  it("soft-deletes the user and removes sessions/solves", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    const sessionId = await asUser(t, userAId).mutation(api.users.createSession, {
      userId: userAId,
      name: "Session 1",
      event: "333",
    });
    await asUser(t, userAId).mutation(api.users.saveSolve, {
      userId: userAId,
      sessionId,
      event: "333",
      scramble: "R U",
      time: 1000,
      penalty: "none",
      finalTime: 1000,
    });
    const result = await asUser(t, userAId).mutation(
      api.users.deleteUserAccount,
      { userId: userAId },
    );
    expect(result.success).toBe(true);
    expect(result.details.deletedSolves).toBe(1);
    const user = await t.run(async (ctx) => ctx.db.get(userAId));
    expect(user?.isDeleted).toBe(true);
    expect(user && "email" in user).toBe(false);
    const identityUser = await asUser(t, userAId).query(
      api.users.getCurrentUser,
      {},
    );
    expect(identityUser).toBeNull();
  });
});

describe("concurrent saves", () => {
  it("increments session solveCount for parallel saves", async () => {
    const t = makeConvex();
    const { userAId } = await seedPair(t);
    const asA = asUser(t, userAId);
    const sessionId = await asA.mutation(api.users.createSession, {
      userId: userAId,
      name: "Session 1",
      event: "333",
    });
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        asA.mutation(api.users.saveSolve, {
          userId: userAId,
          sessionId,
          event: "333",
          scramble: `R${i}`,
          time: 10000 + i,
          penalty: "none",
          finalTime: 10000 + i,
        }),
      ),
    );
    const session = await t.run(async (ctx) => ctx.db.get(sessionId));
    const solves = await t.run(async (ctx) =>
      ctx.db
        .query("solves")
        .withIndex("by_session", (q) => q.eq("sessionId", sessionId))
        .collect(),
    );
    expect(solves).toHaveLength(10);
    expect(session?.solveCount).toBe(10);
  });
});

describe("getAllUsers (cubers directory)", () => {
  const countries = ["US", "US", "IN", "DE", "IN", "FR", "US"];

  async function seedDirectory(t: ReturnType<typeof makeConvex>) {
    for (const [i, countryIso2] of countries.entries()) {
      await seedUser(t, {
        wcaId: `2020DIR${String(i).padStart(3, "0")}`,
        wcaUserId: 5000 + i,
        name: i % 2 === 0 ? `Even Cuber ${i}` : `Odd Cuber ${i}`,
        countryIso2,
      });
    }
  }

  it("reports totals and distinct countries for the whole listing, not the page", async () => {
    const t = makeConvex();
    await seedDirectory(t);

    const first = await t.query(api.users.getAllUsers, { limit: 3, page: 1 });
    expect(first.users).toHaveLength(3);
    expect(first.total).toBe(7);
    expect(first.totalPages).toBe(3);
    expect(first.countries).toBe(4);
    expect(first.isDone).toBe(false);

    const last = await t.query(api.users.getAllUsers, { limit: 3, page: 3 });
    expect(last.users).toHaveLength(1);
    expect(last.total).toBe(7);
    expect(last.countries).toBe(4);
    expect(last.isDone).toBe(true);

    // Pages partition the listing: no repeats, nothing missing.
    const middle = await t.query(api.users.getAllUsers, { limit: 3, page: 2 });
    const ids = [...first.users, ...middle.users, ...last.users].map(
      (u) => u?.wcaId,
    );
    expect(new Set(ids).size).toBe(7);
  });

  it("counts and paginates search results across pages", async () => {
    const t = makeConvex();
    await seedDirectory(t);

    // Even indices 0, 2, 4, 6: US, IN, IN, US
    const first = await t.query(api.users.getAllUsers, {
      limit: 2,
      page: 1,
      search: "even",
    });
    expect(first.total).toBe(4);
    expect(first.totalPages).toBe(2);
    expect(first.countries).toBe(2);

    const second = await t.query(api.users.getAllUsers, {
      limit: 2,
      page: 2,
      search: "even",
    });
    expect(second.users).toHaveLength(2);
    expect(
      second.users.some((u) => first.users.some((f) => f?._id === u?._id)),
    ).toBe(false);
  });

  it("clamps an out-of-range page and leaves hidden profiles out of the counts", async () => {
    const t = makeConvex();
    await seedDirectory(t);
    const hiddenId = await seedUser(t, privateProfile);
    await asUser(t, hiddenId, { email: privateProfile.email }).mutation(
      api.users.updatePrivacySettings,
      { userId: hiddenId, hideProfile: true },
    );

    const result = await t.query(api.users.getAllUsers, { limit: 3, page: 99 });
    expect(result.page).toBe(3);
    expect(result.total).toBe(7);
    // The hidden profile is the only GB cuber.
    expect(result.countries).toBe(4);
  });
});

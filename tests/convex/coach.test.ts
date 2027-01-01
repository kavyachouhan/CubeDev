import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import { asUser, makeConvex, seedPair, seedUser } from "../setup/convex";
import { privateProfile } from "../fixtures/users";

const coachArgs = {
  skillLevel: "intermediate" as const,
  primaryEvent: "333",
  goalType: "sub-20" as const,
  targetDate: Date.now() + 30 * 24 * 60 * 60 * 1000,
  dailyPracticeMinutes: 30,
};

describe("training plan changes", () => {
  async function setup() {
    const t = makeConvex();
    const { userAId, userBId } = await seedPair(t);
    const owner = asUser(t, userAId);
    const profileId = await owner.mutation(api.coach.saveCoachProfile, {
      userId: userAId,
      ...coachArgs,
    });
    const planId = await owner.mutation(api.coach.generateTrainingPlan, {
      userId: userAId,
      profileId,
      weekNumber: 1,
    });
    const plan = () => t.run((ctx) => ctx.db.get(planId));
    const dayIndex = (await plan())!.dailyPlans.findIndex(
      (d) => !d.isRestDay && d.activities.length > 0,
    );
    expect(dayIndex).toBeGreaterThanOrEqual(0);
    return { t, owner, stranger: asUser(t, userBId), planId, plan, dayIndex };
  }

  it("are refused for anyone but the plan's owner", async () => {
    const { t, stranger, planId, plan, dayIndex } = await setup();
    const before = await plan();
    const complete = { planId, dayIndex, activityIndex: 0, completed: true };
    const skip = { planId, dayIndex, reason: "Skipped by someone else" };

    await expect(
      stranger.mutation(api.coach.updateActivityCompletion, complete),
    ).rejects.toThrow(/Not authorized/);
    await expect(stranger.mutation(api.coach.skipTrainingDay, skip)).rejects.toThrow(
      /Not authorized/,
    );
    await expect(t.mutation(api.coach.updateActivityCompletion, complete)).rejects.toThrow(
      /Not authenticated/,
    );
    await expect(t.mutation(api.coach.skipTrainingDay, skip)).rejects.toThrow(
      /Not authenticated/,
    );
    expect(await plan()).toEqual(before);
  });

  it("let the owner complete an activity and undo it", async () => {
    const { owner, planId, plan, dayIndex } = await setup();
    const activity = async () => (await plan())!.dailyPlans[dayIndex].activities[0];
    const args = { planId, dayIndex, activityIndex: 0 };

    await owner.mutation(api.coach.updateActivityCompletion, { ...args, completed: true });
    expect((await activity()).completed).toBe(true);
    expect((await activity()).completedAt).toBeTypeOf("number");

    await owner.mutation(api.coach.updateActivityCompletion, { ...args, completed: false });
    expect((await activity()).completed).toBe(false);
    expect((await activity()).completedAt).toBeUndefined();
  });

  it("let the owner skip a day", async () => {
    const { owner, planId, plan, dayIndex } = await setup();
    const trainingDays = (await plan())!.dailyPlans.filter((d) => !d.isRestDay).length;

    await owner.mutation(api.coach.skipTrainingDay, { planId, dayIndex, reason: "Travelling" });
    const after = (await plan())!;
    expect(after.dailyPlans[dayIndex]).toMatchObject({
      isRestDay: true,
      isCompleted: true,
      focus: "Travelling",
      activities: [],
    });
    expect(after.totalDays).toBe(trainingDays - 1);
  });
});

describe("coach privacy", () => {
  it("owner mutations require matching identity", async () => {
    const t = makeConvex();
    const { userAId, userBId } = await seedPair(t);
    await expect(
      asUser(t, userBId).mutation(api.coach.saveCoachProfile, {
        userId: userAId,
        ...coachArgs,
      }),
    ).rejects.toThrow(/Not authorized/);

    await asUser(t, userAId).mutation(api.coach.saveCoachProfile, {
      userId: userAId,
      ...coachArgs,
    });
    const own = await asUser(t, userAId).query(api.coach.getCoachProfile, {
      userId: userAId,
    });
    expect(own?.onboardingCompleted).toBe(true);
    const other = await asUser(t, userBId).query(api.coach.getCoachProfile, {
      userId: userAId,
    });
    expect(other).toBeNull();
  });

  it("hides coach-by-WCA data when hideProfile is set", async () => {
    const t = makeConvex();
    const userId = await seedUser(t, privateProfile);
    await asUser(t, userId, { email: privateProfile.email }).mutation(
      api.users.updatePrivacySettings,
      { userId, hideProfile: true },
    );
    await asUser(t, userId).mutation(api.coach.saveCoachProfile, {
      userId,
      ...coachArgs,
    });

    const profile = await t.query(api.coach.getCoachProfileByWcaId, {
      wcaId: privateProfile.wcaId,
    });
    expect(profile).toBeNull();

    const stats = await t.query(api.coach.getProgressStatsByWcaId, {
      wcaId: privateProfile.wcaId,
    });
    expect(stats).toBeNull();

    const goals = await t.query(api.coach.getGoalHistoryByWcaId, {
      wcaId: privateProfile.wcaId,
    });
    expect(goals).toEqual([]);
  });
});

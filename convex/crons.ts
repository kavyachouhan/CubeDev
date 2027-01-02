import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Run every hour to process expired challenge rooms
crons.interval(
  "process-expired-rooms",
  { minutes: 60 }, // Every hour
  internal.challengeRooms.processExpiredRooms,
);

// Run every 6 hours to update user challenge stats
crons.interval(
  "update-user-challenge-stats",
  { hours: 6 },
  internal.challengeStats.updateAllUserStats,
);

// Every automated notification goes through this one job. It reads only the
// users whose own time has come, so most runs find nothing to do.
crons.interval(
  "dispatch-notifications",
  { minutes: 5 },
  internal.notificationDispatch.dispatchDue,
  {},
);

crons.interval(
  "prune-notifications",
  { hours: 24 },
  internal.notificationDispatch.prune,
  {},
);

export default crons;

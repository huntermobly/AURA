import cron from "node-cron";
import { rebalanceDueSlots } from "../admin/allotment/allotment.service.js";
import { updateSeenCounts } from "../admin/announcements/announcements.js";
import { remindDueTasks } from "../admin/ops/routes.js";
import { releaseDueProblems } from "../admin/problems/problems.js";
import { escalateOverdueComplaints, markOverdueRewards } from "../admin/rewards/rewards.js";

import { expireInvites } from "../admin/replacement/replacement.service.js";
import { expireWaitlistOffers } from "../admin/replacement/waitlist.js";
import { lockTeamsIfDue } from "../admin/teams/lock.js";
import { listEventIds } from "../core/events.js";
import { stats } from "../core/stats.js";
import { removeExpired } from "../core/accounts.js";
import { matchTravelCircles } from "../participant/circles.js";
import { sendMentorReminders, sendProgressReminders } from "../participant/jobs.js";

// Jobs that run on a schedule while the server is on.

function forEachEvent(name: string, fn: (eventId: string) => Promise<unknown>) {
  return async () => {
    for (const eventId of await listEventIds()) {
      try {
        await fn(eventId);
      } catch (err) {
        console.error(`[job:${name}] ${eventId} failed`, err);
      }
    }
  };
}

export function startJobs(): () => void {
  const tasks = [
    cron.schedule("* * * * *", forEachEvent("teamLock", lockTeamsIfDue), { name: "teamLock", noOverlap: true }),
    cron.schedule("* * * * *", forEachEvent("replacementExpiry", expireInvites), {
      name: "replacementExpiry",
      noOverlap: true,
    }),
    cron.schedule("* * * * *", forEachEvent("waitlistExpiry", expireWaitlistOffers), {
      name: "waitlistExpiry",
      noOverlap: true,
    }),
    cron.schedule("* * * * *", forEachEvent("problemRelease", releaseDueProblems), { name: "problemRelease", noOverlap: true }),
    cron.schedule("* * * * *", forEachEvent("taskReminders", remindDueTasks), { name: "taskReminders", noOverlap: true }),
    cron.schedule("* * * * *", forEachEvent("seenCounts", updateSeenCounts), { name: "seenCounts", noOverlap: true }),
    cron.schedule("*/10 * * * *", forEachEvent("rewardOverdue", markOverdueRewards), { name: "rewardOverdue", noOverlap: true }),
    cron.schedule("*/10 * * * *", forEachEvent("complaintEscalation", escalateOverdueComplaints), {
      name: "complaintEscalation",
      noOverlap: true,
    }),
    cron.schedule("*/5 * * * *", forEachEvent("rebalance", rebalanceDueSlots), { name: "rebalance", noOverlap: true }),
    cron.schedule("* * * * *", forEachEvent("mentorReminders", sendMentorReminders), { name: "mentorReminders", noOverlap: true }),
    cron.schedule("0 */3 * * *", forEachEvent("progressReminders", sendProgressReminders), { name: "progressReminders", noOverlap: true }),
    cron.schedule("*/30 * * * *", forEachEvent("travelCircles", matchTravelCircles), { name: "travelCircles", noOverlap: true }),
    cron.schedule("15 * * * *", () => removeExpired().catch((e) => console.error("[job:removeExpired] failed", e)), { name: "removeExpired", noOverlap: true }),
    // Nightly full recount corrects any drift in the live counters.
    cron.schedule("0 3 * * *", forEachEvent("statsRecompute", stats.recompute), {
      name: "statsRecompute",
      timezone: "Asia/Kolkata",
    }),
  ];
  stats.start();
  console.log("[jobs] started");

  return () => {
    for (const t of tasks) void t.stop();
    stats.stop();
  };
}

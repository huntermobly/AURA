import { Timestamp } from "../core/db.js";
import { col } from "../core/events.js";
import { enqueue } from "../core/outbox.js";
import { formatTime } from "../core/time.js";

const REMIND_BEFORE_MS = 10 * 60_000;

async function tellTeam(eventId: string, teamId: string, reply: string, dedupeKey: string) {
  const team = await col(eventId, "teams").doc(teamId).get();
  for (const uid of (team.get("memberUids") as string[] | undefined) ?? []) {
    await enqueue({ channel: "app", uid, template: "command_reply", vars: { reply }, dedupeKey, eventId });
  }
}

/**
 * Every minute: reminds teams whose mentor session starts within 10 minutes. The
 * key holds the booking, so each one is reminded once, whenever the job runs.
 */
export async function sendMentorReminders(eventId: string, now = Date.now()) {
  const slots = await col(eventId, "mentorSlots")
    .where("status", "==", "booked")
    .where("startAt", ">", Timestamp.fromMillis(now))
    .where("startAt", "<=", Timestamp.fromMillis(now + REMIND_BEFORE_MS))
    .get();
  for (const s of slots.docs) {
    await tellTeam(eventId, s.get("teamId"), `Your mentor session starts at ${formatTime(s.get("startAt"))}.`, `mentor_reminder_${s.id}_${s.get("teamId")}`);
  }
  return slots.size;
}

export async function sendProgressReminders(eventId: string, now = Date.now()) {
  const teams = await col(eventId, "teams").get();
  for (const t of teams.docs) await tellTeam(eventId, t.id, "Please post your team progress update.", `progress_${t.id}_${Math.floor(now / 10_800_000)}`);
  return teams.size;
}

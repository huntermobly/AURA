import { FieldValue, Timestamp } from "firebase-admin/firestore";
import type { AnnouncementBody } from "@hackos/shared";
import { writeAudit } from "../../core/audit.js";
import { resolveAudience } from "../../core/audience.js";
import { col } from "../../core/events.js";
import { enqueueMany } from "../../core/outbox.js";

// Announcements (plan D18).

/**
 * Saves the announcement, then fans it out: one outbox message per recipient
 * (deterministic IDs, batched). Emergency messages get priority 0, which the
 * delivery worker handles before everything else.
 */
export async function sendAnnouncement(eventId: string, body: AnnouncementBody, actor: string) {
  const ref = col(eventId, "announcements").doc();
  await ref.create({ ...body, createdBy: actor, seenCount: 0, createdAt: FieldValue.serverTimestamp() });

  const uids = await resolveAudience(eventId, body.audience);
  const queued = await enqueueMany(
    uids.map((uid) => ({
      channel: "app" as const,
      uid,
      template: "announcement",
      vars: { title: body.title, body: body.body },
      priority: body.emergency ? 0 : 1,
      dedupeKey: `announcement_${ref.id}`,
      eventId,
    })),
  );
  await ref.update({ recipients: uids.length, sentAt: FieldValue.serverTimestamp() });
  await writeAudit({
    eventId,
    actor,
    action: body.emergency ? "announcement.emergency" : "announcement.send",
    target: ref.id,
    after: { audience: body.audience, recipients: uids.length },
  });
  return { id: ref.id, recipients: uids.length, queued };
}

/** Cron (every minute): refreshes seenCount for announcements from the last two days with count() queries. */
export async function updateSeenCounts(eventId: string, now = Date.now()) {
  const recent = await col(eventId, "announcements")
    .where("createdAt", ">=", Timestamp.fromMillis(now - 2 * 86_400_000))
    .get();
  let updated = 0;
  for (const a of recent.docs) {
    const seen = (await a.ref.collection("seen").count().get()).data().count;
    if (seen !== a.get("seenCount")) {
      await a.ref.update({ seenCount: seen });
      updated++;
    }
  }
  return updated;
}

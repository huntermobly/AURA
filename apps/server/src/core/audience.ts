import type { Audience } from "@aura/shared";
import { COL } from "@aura/shared";
import { db } from "./db.js";
import { col } from "./events.js";

// Who an announcement or schedule change reaches (plan D16, D18).
// Participants who were merged away or withdrew are never included.

const PARTICIPANT_FIELD = { track: "track", room: "roomId", team: "teamId" } as const;

export async function resolveAudience(eventId: string, audience: Audience): Promise<string[]> {
  const participants = col(eventId, "participants");
  const uids = new Set<string>();

  if (audience.type === "all") {
    const snap = await participants.get();
    for (const p of snap.docs) if (!p.get("mergedInto") && !p.get("withdrawnAt")) uids.add(p.id);
    return [...uids];
  }

  if (audience.type === "role") {
    for (const role of audience.ids) {
      if (role === "participant") {
        for (const uid of await resolveAudience(eventId, { type: "all", ids: [] })) uids.add(uid);
        continue;
      }
      const staff = await db.collection(COL.users).where("eventId", "==", eventId).where("role", "==", role).get();
      for (const s of staff.docs) uids.add(s.id);
    }
    return [...uids];
  }

  const snap = await participants.where(PARTICIPANT_FIELD[audience.type], "in", audience.ids).get();
  for (const p of snap.docs) if (!p.get("mergedInto") && !p.get("withdrawnAt")) uids.add(p.id);
  return [...uids];
}

import { COL } from "@aura/shared";
import { FieldValue, db } from "../../core/db.js";
import { writeAudit } from "../../core/audit.js";
import { col } from "../../core/events.js";
import { conflict, notFound } from "../../core/http.js";

import { nameSimilarity, normalizeText } from "./similarity.js";

// Duplicate detection and merging (plan D8).

/** Name similarity at or above this, with the same college, counts as a likely duplicate. */
export const FUZZY_THRESHOLD = 0.92;

interface Person {
  uid: string;
  name: string;
  college: string;

  emailHash?: string;
}

const pairId = (a: string, b: string) => (a < b ? `${a}_${b}` : `${b}_${a}`);

async function loadPeople(eventId: string): Promise<Person[]> {
  const participants = await col(eventId, "participants").get();
  const active = participants.docs.filter((d) => !d.get("mergedInto"));
  const users = active.length
    ? await db.getAll(...active.map((d) => db.collection(COL.users).doc(d.id)))
    : [];
  return active.map((d, i) => ({
    uid: d.id,
    name: normalizeText(d.get("name")),
    college: normalizeText(d.get("college")),

    emailHash: users[i]?.get("emailHash"),
  }));
}

/**
 * Finds exact matches (same email) and fuzzy matches (similar name,
 * same college) and saves the new ones. Pairs already
 * recorded, including dismissed ones, are left alone. Returns how many were new.
 */
export async function detectDuplicates(eventId: string): Promise<number> {
  const people = await loadPeople(eventId);
  const found = new Map<string, { uidA: string; uidB: string; matchType: string; score: number }>();

  for (let i = 0; i < people.length; i++) {
    for (let j = i + 1; j < people.length; j++) {
      const a = people[i]!;
      const b = people[j]!;
      let matchType: string | null = null;
      let score = 1;
      if (a.emailHash && a.emailHash === b.emailHash) matchType = "email";
      else if (a.college && a.college === b.college) {
        score = nameSimilarity(a.name, b.name);
        if (score >= FUZZY_THRESHOLD) matchType = "fuzzy";
      }
      if (matchType) {
        const [uidA, uidB] = a.uid < b.uid ? [a.uid, b.uid] : [b.uid, a.uid];
        found.set(pairId(a.uid, b.uid), { uidA, uidB, matchType, score: Math.round(score * 1000) / 1000 });
      }
    }
  }

  const rows = [...found].map(([id, dup]) => ({
    ref: col(eventId, "duplicates").doc(id),
    data: { ...dup, status: "open", detectedAt: FieldValue.serverTimestamp() },
  }));
  return (await db.createMissing(rows)).size;
}

/**
 * Keeps the earlier registration, moves team membership to it when it has no
 * team of its own, and marks the other record as merged.
 */
export async function mergeDuplicate(eventId: string, dupId: string, actor: string, reason: string) {
  return db.runTransaction(async (tx) => {
    const dupRef = col(eventId, "duplicates").doc(dupId);
    const dup = await tx.get(dupRef);
    if (!dup.exists) throw notFound("Duplicate");
    if (dup.get("status") !== "open") throw conflict(`Duplicate is already ${dup.get("status")}`);

    const [a, b] = await tx.getAll(
      col(eventId, "participants").doc(dup.get("uidA")),
      col(eventId, "participants").doc(dup.get("uidB")),
    );
    if (!a?.exists || !b?.exists) throw notFound("Participant");
    const aFirst = a.get("registeredAt").toMillis() <= b.get("registeredAt").toMillis();
    const keep = aFirst ? a : b;
    const drop = aFirst ? b : a;

    const dropTeamId = drop.get("teamId") as string | undefined;
    const keepTeamId = keep.get("teamId") as string | undefined;
    const dropTeam = dropTeamId ? await tx.get(col(eventId, "teams").doc(dropTeamId)) : null;

    const keepUpdate: Record<string, unknown> = {};
    if (dropTeam?.exists) {
      let members = (dropTeam.get("memberUids") as string[]).filter((u) => u !== drop.id);
      let leader = dropTeam.get("leaderUid") as string | undefined;
      if (!keepTeamId) {
        // The kept record takes the dropped record's place in its team.
        members = [...members, keep.id];
        keepUpdate.teamId = dropTeamId;
        if (dropTeam.get("track")) keepUpdate.track = dropTeam.get("track");
        if (leader === drop.id) leader = keep.id;
      } else if (leader === drop.id) {
        leader = members[0];
      }
      tx.update(dropTeam.ref, { memberUids: members, leaderUid: leader ?? FieldValue.delete() });
    }

    if (Object.keys(keepUpdate).length) tx.update(keep.ref, keepUpdate);
    tx.update(drop.ref, {
      mergedInto: keep.id,
      status: "rejected",
      teamId: FieldValue.delete(),
      eligibility: { result: "rejected", reason: `Duplicate of ${keep.get("name")}`, override: true },
    });
    tx.update(dupRef, { status: "merged", keptUid: keep.id, resolvedBy: actor, reason });

    await writeAudit(
      {
        eventId,
        actor,
        action: "duplicate.merge",
        target: drop.id,
        before: { teamId: dropTeamId ?? null },
        after: { mergedInto: keep.id, keptTeamId: keepUpdate.teamId ?? keepTeamId ?? null },
        reason,
      },
      tx,
    );
    return { kept: keep.id, merged: drop.id };
  });
}

export async function dismissDuplicate(eventId: string, dupId: string, actor: string, reason: string) {
  await db.runTransaction(async (tx) => {
    const ref = col(eventId, "duplicates").doc(dupId);
    const dup = await tx.get(ref);
    if (!dup.exists) throw notFound("Duplicate");
    if (dup.get("status") !== "open") throw conflict(`Duplicate is already ${dup.get("status")}`);
    tx.update(ref, { status: "dismissed", resolvedBy: actor, reason });
    await writeAudit({ eventId, actor, action: "duplicate.dismiss", target: dupId, reason }, tx);
  });
}

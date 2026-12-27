import { randomBytes } from "node:crypto";
import { addMemberTx, assertCanTakePart, removeMemberTx } from "../admin/teams/membership.js";
import { db, FieldValue } from "../core/db.js";
import { col, getEvent } from "../core/events.js";
import { badRequest, conflict, notFound } from "../core/http.js";

export const inviteCode = () => randomBytes(6).toString("base64url").toUpperCase().slice(0, 8);

export async function createTeam(eventId: string, uid: string, name: string, track?: string) {
  const event = await getEvent(eventId);
  if (event.teamsLockedAt || Date.now() >= event.deadlines.teamLock.toMillis()) throw conflict("Teams are locked");
  if (track && !event.tracks.includes(track)) throw badRequest(`Unknown track "${track}"`);
  const ref = col(eventId, "teams").doc();
  await db.runTransaction(async (tx) => {
    const p = await tx.get(col(eventId, "participants").doc(uid));
    if (!p.exists) throw notFound("Participant");
    assertCanTakePart(p);
    if (p.get("teamId")) throw conflict("Already in a team");
    const teamTrack = track ?? p.get("track");
    tx.create(ref, { name, inviteCode: inviteCode(), leaderUid: uid, memberUids: [uid], track: teamTrack, status: "forming", createdAt: FieldValue.serverTimestamp() });
    tx.update(p.ref, { teamId: ref.id, track: teamTrack });
  });
  return { id: ref.id, ...(await ref.get()).data() };
}

export async function joinTeam(eventId: string, uid: string, code: string) {
  const event = await getEvent(eventId);
  const found = await col(eventId, "teams").where("inviteCode", "==", code.toUpperCase()).limit(1).get();
  const team = found.docs[0];
  if (!team) throw notFound("Invite code");
  await db.runTransaction(async (tx) => {
    const apply = await addMemberTx(tx, eventId, team.id, uid, { teamMax: event.teamMax });
    apply();
  });
  return { teamId: team.id };
}

export async function leaveTeam(eventId: string, uid: string) {
  const p = await col(eventId, "participants").doc(uid).get();
  const teamId = p.get("teamId") as string | undefined;
  if (!teamId) throw conflict("Not in a team");
  await db.runTransaction(async (tx) => {
    const apply = await removeMemberTx(tx, eventId, teamId, uid);
    apply();
  });
}

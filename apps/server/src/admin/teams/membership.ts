import { FieldValue, type DocumentSnapshot, type Transaction } from "../../core/db.js";
import { col } from "../../core/events.js";
import { conflict, notFound } from "../../core/http.js";

// Team membership changes inside a transaction. Used by the admin team routes,
// the replacement engine and the student app's routes. All reads happen before
// any write, as transactions require.

/** Stops people who were rejected, merged away or withdrew from joining teams and booking slots. */
export function assertCanTakePart(p: DocumentSnapshot) {
  if (p.get("mergedInto")) throw conflict("This record was merged into another");
  if (p.get("status") === "rejected") throw conflict("Your registration was not accepted, so you can't do this");
  if (p.get("withdrawnAt")) throw conflict("You withdrew from the event. Ask an organizer to add you back.");
}
export interface MembershipOptions {
  teamMax: number;
  /** Admin force-add: allowed on locked teams and above the size limit. */
  force?: boolean;
}

export async function addMemberTx(
  tx: Transaction,
  eventId: string,
  teamId: string,
  uid: string,
  opts: MembershipOptions,
) {
  const teamRef = col(eventId, "teams").doc(teamId);
  const pRef = col(eventId, "participants").doc(uid);
  const [team, p] = await tx.getAll(teamRef, pRef);
  if (!team?.exists) throw notFound("Team");
  if (!p?.exists) throw notFound("Participant");
  if (p.get("mergedInto")) throw conflict("This record was merged into another");
  if (p.get("teamId")) throw conflict("Participant is already in a team");

  const members = team.get("memberUids") as string[];
  if (!opts.force) {
    assertCanTakePart(p);
    if (team.get("status") === "locked") throw conflict("Team is locked");
    if (members.length >= opts.teamMax) throw conflict(`Team is full (max ${opts.teamMax})`);
  }
  return () => {
    // The first person in an empty team leads it.
    tx.update(teamRef, { memberUids: FieldValue.arrayUnion(uid), ...(members.length ? {} : { leaderUid: uid }) });
    const update: Record<string, unknown> = { teamId, withdrawnAt: FieldValue.delete() };
    if (team.get("track")) update.track = team.get("track");
    if (team.get("status") === "locked" && p.get("status") === "eligible") update.status = "team_locked";
    tx.update(pRef, update);
    return { before: members, after: [...members, uid] };
  };
}

export async function removeMemberTx(
  tx: Transaction,
  eventId: string,
  teamId: string,
  uid: string,
  opts: { force?: boolean } = {},
) {
  const teamRef = col(eventId, "teams").doc(teamId);
  const pRef = col(eventId, "participants").doc(uid);
  const [team, p] = await tx.getAll(teamRef, pRef);
  if (!team?.exists) throw notFound("Team");
  const members = team.get("memberUids") as string[];
  if (!members.includes(uid)) throw conflict("Not a member of this team");
  if (!opts.force && team.get("status") === "locked") throw conflict("Team is locked");

  return () => {
    const rest = members.filter((m) => m !== uid);
    const update: Record<string, unknown> = { memberUids: rest };
    if (team.get("leaderUid") === uid) update.leaderUid = rest[0] ?? FieldValue.delete();
    tx.update(teamRef, update);
    if (p?.exists) {
      const pUpdate: Record<string, unknown> = { teamId: FieldValue.delete() };
      if (p.get("status") === "team_locked") pUpdate.status = "eligible";
      tx.update(pRef, pUpdate);
    }
    return { before: members, after: rest };
  };
}

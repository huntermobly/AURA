import { FieldValue, Timestamp, db } from "../../core/db.js";
import { writeAudit } from "../../core/audit.js";
import { col, getEvent } from "../../core/events.js";
import { conflict, forbidden, notFound } from "../../core/http.js";
import { enqueue, enqueueMany } from "../../core/outbox.js";
import { formatWhen } from "../../core/time.js";
import { organizerUids } from "../rewards/rewards.js";
import { addMemberTx } from "../teams/membership.js";
import { INVITE_TTL_MS } from "./replacement.service.js";

// Waitlist (plan D11): eligible people first, then by registration time.
// Seats offered by hand expire like replacement invitations. Seats offered by
// the replacement chain carry a replacementId and are expired by that chain.

export async function recomputeWaitlist(eventId: string) {
  const snap = await col(eventId, "waitlist").get();
  const waiting = snap.docs
    .filter((d) => d.get("status") === "waiting")
    .sort(
      (a, b) =>
        Number(b.get("eligible")) - Number(a.get("eligible")) ||
        a.get("registeredAt").toMillis() - b.get("registeredAt").toMillis(),
    );
  const writer = db.batch();
  waiting.forEach((d, i) => {
    if (d.get("position") !== i + 1) writer.update(d.ref, { position: i + 1 });
  });
  await writer.commit();
  return waiting.length;
}

/** Puts registered participants on the waitlist. People already on it are skipped. */
export async function addToWaitlist(eventId: string, uids: string[], actor: string) {
  const participants = await db.getAll(...uids.map((u) => col(eventId, "participants").doc(u)));
  const existing = await db.getAll(...uids.map((u) => col(eventId, "waitlist").doc(u)));
  const result = { added: [] as string[], skipped: [] as { uid: string; reason: string }[] };

  const batch = db.batch();
  participants.forEach((p, i) => {
    const uid = uids[i]!;
    if (!p.exists) return result.skipped.push({ uid, reason: "Not registered" });
    if (p.get("mergedInto")) return result.skipped.push({ uid, reason: "Merged into another record" });
    if (p.get("teamId")) return result.skipped.push({ uid, reason: "Already in a team" });
    if (p.get("status") === "rejected") return result.skipped.push({ uid, reason: "Registration was not accepted" });
    // Someone whose offer expired or who declined it can go back on the list.
    if (["waiting", "offered"].includes(existing[i]?.get("status"))) return result.skipped.push({ uid, reason: "Already on the waitlist" });
    batch.set(col(eventId, "waitlist").doc(uid), {
      position: 0,
      eligible: p.get("eligibility.result") === "eligible",
      status: "waiting",
      registeredAt: p.get("registeredAt"),
    });
    result.added.push(uid);
  });
  await batch.commit();
  if (result.added.length) {
    await recomputeWaitlist(eventId);
    await writeAudit({ eventId, actor, action: "waitlist.add", target: eventId, after: { uids: result.added } });
  }
  return result;
}

/** Organizer offers a waitlist seat by hand. The offer expires after the invite TTL. */
export async function offerSeat(eventId: string, uid: string, actor: string) {
  const expiresAt = Timestamp.fromMillis(Date.now() + INVITE_TTL_MS);
  await db.runTransaction(async (tx) => {
    const ref = col(eventId, "waitlist").doc(uid);
    const w = await tx.get(ref);
    if (!w.exists) throw notFound("Waitlist entry");
    if (w.get("status") !== "waiting") throw conflict(`Entry is already ${w.get("status")}`);
    tx.update(ref, { status: "offered", offeredAt: FieldValue.serverTimestamp(), offerExpiresAt: expiresAt });
    await writeAudit({ eventId, actor, action: "waitlist.offer", target: uid }, tx);
  });
  await enqueue({
    channel: "app",
    uid,
    template: "waitlist_offer",
    vars: { expiresAt: formatWhen(expiresAt) },
    dedupeKey: `waitlist_offer_${expiresAt.toMillis()}`,
    eventId,
  });
}

/**
 * Finds a team for someone from the waitlist: the smallest one with a free seat,
 * in their own track first. Returns null when every team is full.
 */
async function teamWithSeat(eventId: string, track: string | undefined, teamMax: number) {
  const teams = (await col(eventId, "teams").get()).docs
    .map((t) => ({ id: t.id, size: (t.get("memberUids") as string[]).length, sameTrack: t.get("track") === track }))
    .filter((t) => t.size > 0 && t.size < teamMax)
    .sort((a, b) => Number(b.sameTrack) - Number(a.sameTrack) || a.size - b.size || a.id.localeCompare(b.id));
  return teams[0]?.id ?? null;
}

/**
 * The person accepts or declines a hand-made seat offer. Accepting puts them in a
 * team with a free seat and tells them, the team and the organizers. Offers from
 * the replacement chain go through accept/decline in replacement.service instead.
 */
export async function respondToOffer(eventId: string, uid: string, accepted: boolean) {
  const event = await getEvent(eventId);
  const joined = await db.runTransaction(async (tx) => {
    const ref = col(eventId, "waitlist").doc(uid);
    const w = await tx.get(ref);
    if (!w.exists) throw notFound("Waitlist entry");
    if (w.get("status") !== "offered") throw conflict("There is no open offer");
    if (w.get("replacementId")) throw forbidden("Answer this offer through the replacement invitation");
    if ((w.get("offerExpiresAt") as Timestamp).toMillis() < Date.now()) throw conflict("The offer expired");
    const p = await tx.get(col(eventId, "participants").doc(uid));
    const teamId = accepted && !p.get("teamId") ? await teamWithSeat(eventId, p.get("track"), event.teamMax) : null;
    const apply = teamId ? await addMemberTx(tx, eventId, teamId, uid, { teamMax: event.teamMax, force: true }) : null;
    const team = teamId ? await tx.get(col(eventId, "teams").doc(teamId)) : null;
    apply?.();
    tx.update(ref, { status: accepted ? "accepted" : "declined", respondedAt: FieldValue.serverTimestamp(), ...(teamId ? { teamId } : {}) });
    await writeAudit({ eventId, actor: uid, action: accepted ? "waitlist.accept" : "waitlist.decline", target: uid, after: { teamId } }, tx);
    return { name: p.get("name") as string, team };
  });
  const { name, team } = joined;
  const say = (to: string, reply: string) => ({ channel: "app" as const, uid: to, template: "command_reply", vars: { reply }, dedupeKey: `waitlist_answer_${uid}_${Date.now()}`, eventId });
  const placed = team ? `They joined ${team.get("name")}.` : "No team has a free seat, so please find them one.";
  await enqueueMany([
    ...(await organizerUids(eventId)).map((o) => say(o, accepted ? `${name} accepted a waitlist seat. ${placed}` : `${name} declined a waitlist seat.`)),
    ...(accepted ? [say(uid, team ? `Your seat is confirmed. You're now in ${team.get("name")}.` : "Your seat is confirmed. An organizer will find you a team.")] : []),
    ...(team ? (team.get("memberUids") as string[]).filter((m) => m !== uid).map((m) => say(m, `${name} joined your team from the waitlist.`)) : []),
  ]);
}

/** Cron: hand-made offers nobody answered in time go to "expired". */
export async function expireWaitlistOffers(eventId: string, now = Timestamp.now()) {
  const snap = await col(eventId, "waitlist")
    .where("status", "==", "offered")
    .where("offerExpiresAt", "<=", now)
    .get();
  const due = snap.docs.filter((d) => !d.get("replacementId"));
  if (!due.length) return 0;
  const batch = db.batch();
  for (const d of due) batch.update(d.ref, { status: "expired" });
  await batch.commit();
  await writeAudit({
    eventId,
    actor: "system",
    action: "waitlist.expire",
    target: eventId,
    after: { uids: due.map((d) => d.id) },
  });
  return due.length;
}

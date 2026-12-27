import { Router } from "express";
import { CheckinBody, CheckinListQuery, PARTICIPANT_STATUSES, UndoCheckinBody } from "@aura/shared";
import { writeAudit } from "../../core/audit.js";
import { eventIdOf, param, requireRole } from "../../core/auth.js";
import { db, FieldValue, Timestamp } from "../../core/db.js";
import { col, page } from "../../core/events.js";
import { conflict, notFound } from "../../core/http.js";
import { enqueue } from "../../core/outbox.js";
import { stats } from "../../core/stats.js";
import { formatWhen } from "../../core/time.js";
import { parseBody, parseQuery } from "../../core/validate.js";

// Arrival check-in (plan D14). A volunteer finds the person by name and marks
// them as arrived; an organizer can undo a mistake.
// Mounted under /api/admin/events/:eventId.
export const checkinsRouter = Router({ mergeParams: true });

const stage = (s: string) => PARTICIPANT_STATUSES.indexOf(s as (typeof PARTICIPANT_STATUSES)[number]);

/** Newest first. Volunteers see the people they checked in themselves. */
checkinsRouter.get("/checkins", requireRole("organizer", "volunteer"), async (req, res) => {
  const eventId = eventIdOf(req);
  const q = parseQuery(req, CheckinListQuery);
  let query = col(eventId, "checkins").orderBy("ts", "desc");
  if (q.filter === "active") query = query.where("undoneAt", "==", null);
  if (q.filter === "undone") query = query.where("undoneAt", "!=", null);
  if (req.user!.role === "volunteer") query = query.where("volunteerUid", "==", req.user!.uid);
  if (q.after) {
    const cursor = await col(eventId, "checkins").doc(q.after).get();
    if (cursor.exists) query = query.startAfter(cursor);
  }
  const { items, next } = page((await query.limit(q.limit + 1).get()).docs, q.limit);
  const people = await db.getAll(...items.map((d) => col(eventId, "participants").doc(d.get("participantId"))));
  res.json({ items: items.map((d, i) => ({ id: d.id, ...d.data(), name: people[i]!.get("name") ?? d.get("participantId") })), next });
});

checkinsRouter.post("/checkins", requireRole("volunteer", "organizer"), async (req, res) => {
  const eventId = eventIdOf(req);
  const body = parseBody(req, CheckinBody);
  const person = await db.runTransaction(async (tx) => {
    const p = await tx.get(col(eventId, "participants").doc(body.participantId));
    if (!p.exists || p.get("mergedInto")) throw notFound("Participant");
    if (p.get("withdrawnAt")) throw conflict(`${p.get("name")} withdrew from the event`);
    if (p.get("status") === "rejected") throw conflict(`${p.get("name")}'s registration was not accepted`);
    const before = p.get("checkedInAt") as Timestamp | undefined;
    if (before) throw conflict(`${p.get("name")} was already checked in (${formatWhen(before)})`);
    const ref = col(eventId, "checkins").doc();
    const ts = Timestamp.now();
    tx.create(ref, { participantId: p.id, volunteerUid: req.user!.uid, ts, note: body.note });
    const status = p.get("roomId") ? "room_assigned" : "checked_in";
    tx.update(p.ref, { checkedInAt: ts, checkinId: ref.id, ...(stage(p.get("status")) < stage(status) ? { status } : {}) });
    await writeAudit({ eventId, actor: req.user!.uid, action: "checkin.create", target: p.id, reason: body.note }, tx);
    return p;
  });
  stats.inc(eventId, "checkedIn");
  if (person.get("slotId")) stats.inc(eventId, `arrivedBySlot.${person.get("slotId")}.arrived`);
  const room = person.get("roomId") ? ((await col(eventId, "rooms").doc(person.get("roomId")).get()).get("name") as string) : null;
  const seat = (person.get("seat") as string | undefined) ?? null;
  await enqueue({
    channel: "app",
    uid: person.id,
    template: "checkin_welcome",
    vars: { room: room ? `Your room is ${room}${seat ? `, seat ${seat}` : ""}.` : "Ask at the desk for your room." },
    dedupeKey: `checkin_welcome_${eventId}`,
    eventId,
  });
  res.status(201).json({ ok: true, name: person.get("name"), room, seat });
});

/** For someone checked in by mistake. */
checkinsRouter.post("/checkins/:id/undo", requireRole("organizer"), async (req, res) => {
  const eventId = eventIdOf(req);
  const { reason } = parseBody(req, UndoCheckinBody);
  await db.runTransaction(async (tx) => {
    const c = await tx.get(col(eventId, "checkins").doc(param(req, "id")));
    if (!c.exists) throw notFound("Check-in");
    if (c.get("undoneAt")) throw conflict("This check-in was already undone");
    const p = await tx.get(col(eventId, "participants").doc(c.get("participantId")));
    tx.update(c.ref, { undoneAt: FieldValue.serverTimestamp(), undoneBy: req.user!.uid, undoReason: reason });
    if (p.exists && p.get("checkinId") === c.id) {
      const early = ["checked_in", "room_assigned"].includes(p.get("status"));
      const back = p.get("slotId") ? "travel_booked" : (p.get("eligibility.result") ?? "registered");
      tx.update(p.ref, { checkedInAt: FieldValue.delete(), checkinId: FieldValue.delete(), ...(early ? { status: back } : {}) });
    }
    await writeAudit({ eventId, actor: req.user!.uid, action: "checkin.undo", target: c.get("participantId"), reason }, tx);
  });
  stats.recomputeSoon(eventId);
  res.json({ ok: true });
});

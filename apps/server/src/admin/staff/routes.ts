import { randomInt } from "node:crypto";
import { Router } from "express";
import {
  ChangeRoleBody,
  COL,
  CreateStaffBody,
  DisableStaffBody,
  STAFF_ROLES,
  VolunteerLoginBody,
  type StaffRole,
} from "@aura/shared";
import { FieldValue, db } from "../../core/db.js";
import { writeAudit } from "../../core/audit.js";
import { requireRole, param } from "../../core/auth.js";
import { endAllSessions, findAccount, saveAccount, startSession } from "../../core/accounts.js";
import { decrypt, lookupHash } from "../../core/crypto.js";
import { col, getEvent } from "../../core/events.js";
import { badRequest, conflict, forbidden, HttpError, notFound } from "../../core/http.js";
import { strictLimiter } from "../../core/rateLimit.js";
import { parseBody, parseQuery } from "../../core/validate.js";
import { z } from "zod";

// Staff and roles (plan D5). Mounted at /api/admin/staff, plus the public
// volunteer PIN login at /api/admin/auth/volunteer-login.

export const staffRouter = Router();
export const volunteerLoginRouter = Router();

/** Super admin may act on any event; an organizer only on their own, and never on organizers. */
function scopeFor(
  user: NonNullable<Express.Request["user"]>,
  targetRole: StaffRole,
  eventId?: string,
): string {
  if (user.role === "superadmin") {
    if (!eventId) throw badRequest("eventId is required");
    return eventId;
  }
  if (targetRole === "organizer") throw forbidden("Only the super admin manages organizers");
  if (eventId && eventId !== user.eventId) throw forbidden("Not your event");
  return user.eventId;
}

async function loadStaff(uid: string) {
  const snap = await db.collection(COL.users).doc(uid).get();
  const role = snap.get("role");
  if (!snap.exists || !STAFF_ROLES.includes(role)) throw notFound("Staff member");
  return { snap, role: role as StaffRole, eventId: snap.get("eventId") as string };
}

const pinKey = (eventId: string, pin: string) => lookupHash(`pin:${eventId}:${pin}`);

staffRouter.post("/", requireRole("organizer"), async (req, res) => {
  const body = parseBody(req, CreateStaffBody);
  const eventId = scopeFor(req.user!, body.role, body.eventId);
  await getEvent(eventId);

  const existing = await findAccount(body.email);
  if (existing) {
    const role = existing.get("role");
    if (!STAFF_ROLES.includes(role)) throw conflict(`This email already has the role "${role}"`);
    // Taking over an account from another event, or an organizer's, needs the right to manage it.
    scopeFor(req.user!, role, existing.get("eventId"));
  }
  const uid = await saveAccount(body.email, { name: body.name, role: body.role, eventId, disabled: false });
  if (existing) await endAllSessions(uid);
  await writeAudit({ eventId, actor: req.user!.uid, action: "staff.create", target: uid, after: { role: body.role, eventId } });
  res.status(201).json({ uid, role: body.role, eventId, name: body.name, email: body.email });
});

staffRouter.get("/", requireRole("organizer"), async (req, res) => {
  const { eventId: requested } = parseQuery(req, z.object({ eventId: z.string().optional() }));
  const eventId = req.user!.role === "superadmin" ? requested : req.user!.eventId;
  let q = db.collection(COL.users).where("role", "in", [...STAFF_ROLES]);
  if (eventId) q = q.where("eventId", "==", eventId);
  const snap = await q.get();
  res.json({
    items: snap.docs.map((d) => ({
      uid: d.id,
      name: d.get("name"),
      email: d.get("emailEnc") ? decrypt(d.get("emailEnc")) : null,
      role: d.get("role"),
      eventId: d.get("eventId"),
      disabled: d.get("disabled") ?? false,
      hasPin: Boolean(d.get("pinKey")),
    })),
  });
});

staffRouter.patch("/:uid/role", requireRole("organizer"), async (req, res) => {
  const body = parseBody(req, ChangeRoleBody);
  const uid = param(req, "uid");
  const staff = await loadStaff(uid);
  scopeFor(req.user!, staff.role, staff.eventId);
  scopeFor(req.user!, body.role, staff.eventId);

  const batch = db.batch();
  batch.update(staff.snap.ref, { role: body.role });
  await writeAudit(
    {
      eventId: staff.eventId,
      actor: req.user!.uid,
      action: "staff.role",
      target: uid,
      before: { role: staff.role },
      after: { role: body.role },
      reason: body.reason,
    },
    batch,
  );
  await batch.commit();
  await endAllSessions(uid); // they sign in again with the new role
  res.json({ uid, role: body.role });
});

staffRouter.post("/:uid/disable", requireRole("organizer"), async (req, res) => {
  const body = parseBody(req, DisableStaffBody);
  const uid = param(req, "uid");
  const staff = await loadStaff(uid);
  scopeFor(req.user!, staff.role, staff.eventId);

  const batch = db.batch();
  batch.update(staff.snap.ref, { disabled: body.disabled });
  await writeAudit(
    {
      eventId: staff.eventId,
      actor: req.user!.uid,
      action: body.disabled ? "staff.disable" : "staff.enable",
      target: uid,
      reason: body.reason,
    },
    batch,
  );
  await batch.commit();
  if (body.disabled) await endAllSessions(uid);
  res.json({ uid, disabled: body.disabled });
});

/** Issues a new 6-digit volunteer PIN. The PIN is returned once and only its hash is stored. */
staffRouter.post("/:uid/pin", requireRole("organizer"), async (req, res) => {
  const uid = param(req, "uid");
  const staff = await loadStaff(uid);
  if (staff.role !== "volunteer") throw badRequest("PINs are only for volunteers");
  scopeFor(req.user!, staff.role, staff.eventId);

  const pins = col(staff.eventId, "volunteerPins");
  const oldKey = staff.snap.get("pinKey") as string | undefined;
  for (let attempt = 0; attempt < 5; attempt++) {
    const pin = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const key = pinKey(staff.eventId, pin);
    try {
      await db.runTransaction(async (tx) => {
        const existing = await tx.get(pins.doc(key));
        if (existing.exists) throw new Error("PIN_TAKEN");
        tx.create(pins.doc(key), { uid, createdAt: FieldValue.serverTimestamp() });
        if (oldKey) tx.delete(pins.doc(oldKey));
        tx.update(staff.snap.ref, { pinKey: key });
        await writeAudit(
          { eventId: staff.eventId, actor: req.user!.uid, action: "staff.pin", target: uid },
          tx,
        );
      });
      res.json({ uid, pin });
      return;
    } catch (err) {
      if ((err as Error).message !== "PIN_TAKEN") throw err;
    }
  }
  throw new HttpError(503, "PIN_EXHAUSTED", "Could not generate a unique PIN, try again");
});

/** Public: a volunteer signs in with the event code and their PIN (plan A2). */
volunteerLoginRouter.post("/volunteer-login", strictLimiter, async (req, res) => {
  const body = parseBody(req, VolunteerLoginBody);
  const fail = () => new HttpError(401, "BAD_LOGIN", "Wrong event code or PIN");

  const events = await db.collection("events").where("code", "==", body.eventCode.toUpperCase()).limit(1).get();
  const event = events.docs[0];
  if (!event) throw fail();
  const pinDoc = await col(event.id, "volunteerPins").doc(pinKey(event.id, body.pin)).get();
  if (!pinDoc.exists) throw fail();

  const uid = pinDoc.get("uid") as string;
  const user = await db.collection(COL.users).doc(uid).get();
  if (user.get("disabled") || user.get("role") !== "volunteer") throw fail();

  res.json({ token: await startSession(uid) });
});

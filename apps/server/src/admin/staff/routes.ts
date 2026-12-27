import { Router } from "express";
import {
  ChangeRoleBody,
  COL,
  CreateStaffBody,
  DisableStaffBody,
  SetPasswordBody,
  STAFF_ROLES,
  type StaffRole,
} from "@aura/shared";
import { db } from "../../core/db.js";
import { writeAudit } from "../../core/audit.js";
import { requireRole, param } from "../../core/auth.js";
import { endAllSessions, findAccount, hashPassword, saveAccount } from "../../core/accounts.js";
import { decrypt } from "../../core/crypto.js";
import { getEvent } from "../../core/events.js";
import { badRequest, conflict, forbidden, notFound } from "../../core/http.js";
import { parseBody, parseQuery } from "../../core/validate.js";
import { z } from "zod";

// Staff and roles (plan D5). Mounted at /api/admin/staff.

export const staffRouter = Router();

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
  const passwordHash = await hashPassword(body.password);
  const uid = await saveAccount(body.email, { name: body.name, role: body.role, eventId, disabled: false, passwordHash });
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

/** Sets a new password and signs the person out everywhere. */
staffRouter.put("/:uid/password", requireRole("organizer"), async (req, res) => {
  const body = parseBody(req, SetPasswordBody);
  const uid = param(req, "uid");
  const staff = await loadStaff(uid);
  scopeFor(req.user!, staff.role, staff.eventId);

  const batch = db.batch();
  batch.update(staff.snap.ref, { passwordHash: await hashPassword(body.password) });
  await writeAudit({ eventId: staff.eventId, actor: req.user!.uid, action: "staff.password", target: uid }, batch);
  await batch.commit();
  await endAllSessions(uid);
  res.json({ uid });
});

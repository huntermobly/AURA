import { randomBytes } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { SkillList } from "@aura/shared";
import { isLocalUploadUrl } from "@aura/shared/local";
import { FieldValue, Timestamp, db, type DocumentSnapshot } from "../core/db.js";
import { allotOne } from "../admin/allotment/allotment.service.js";

import { runEligibility } from "../admin/eligibility/engine.js";
import { accept, decline, onWithdraw } from "../admin/replacement/replacement.service.js";
import { respondToOffer } from "../admin/replacement/waitlist.js";
import { detectDuplicates } from "../admin/registrations/duplicates.js";
import { assertCanTakePart } from "../admin/teams/membership.js";
import { changeEmailTx } from "../core/accounts.js";
import { col, eventRef, getEvent } from "../core/events.js";

import { badRequest, conflict, forbidden, notFound } from "../core/http.js";
import { enqueue, enqueueMany } from "../core/outbox.js";
import { formatWhen } from "../core/time.js";

import { stats } from "../core/stats.js";
import { saveUpload } from "../core/uploads.js";
import { parseBody } from "../core/validate.js";

import { requireParticipant } from "./middleware.js";
import { createTeam, joinTeam, leaveTeam } from "./team.js";
import { matchTravelCircles } from "./circles.js";
import { assertTrack, registerPortalRoutes } from "./portal.js";

const body =
  <T extends z.ZodType>(schema: T) =>
  (req: Parameters<typeof parseBody>[0]) =>
    parseBody(req, schema);
const id = z.string().trim().min(1);
/** A file uploaded to our own local server. */
const uploadUrl = z.url().refine(isLocalUploadUrl, "Upload the file through the app");
const iso = z.iso.datetime({ offset: true });
const participant = (eventId: string, uid: string) => col(eventId, "participants").doc(uid);
const mine = (req: Express.Request) => ({ eventId: req.user!.eventId, uid: req.user!.uid });
const data = (d: DocumentSnapshot) => ({ id: d.id, ...d.data() });

export const participantPublicRouter = Router();
/** Public: the event behind a code (the app needs its ID before login). */
participantPublicRouter.get("/public/event", async (req, res) => {
  const code = z.string().trim().min(1).parse(req.query.code).toUpperCase();
  const s = await db.collection("events").where("code", "==", code).limit(1).get();
  const e = s.docs[0];
  if (!e) throw notFound("Event");
  res.json({ id: e.id, name: e.get("name"), code: e.get("code"), mode: e.get("mode"), startAt: e.get("startAt"), endAt: e.get("endAt"), tracks: e.get("tracks"), venue: (e.get("content") as { venue?: string } | undefined)?.venue ?? "" });
});
export const participantRouter = Router();
participantRouter.use(requireParticipant);

participantRouter.get("/me", async (req, res) => {
  const { eventId, uid } = mine(req);
  const [u, p] = await Promise.all([
    db.collection("users").doc(uid).get(),
    participant(eventId, uid).get(),
  ]);
  // Never send hashes or encrypted values; the email goes out readable for its owner.
  const { emailEnc: _enc, emailHash: _hash, passwordHash, ...profile } = u.data() ?? {};
  res.json({ uid, profile: { ...profile, email: req.user!.email, hasPassword: Boolean(passwordHash) }, registration: p.data() ?? null });
});
participantRouter.get("/status", async (req, res) => {
  const { eventId, uid } = mine(req);
  const p = await participant(eventId, uid).get();
  if (!p.exists) throw notFound("Registration");
  res.json({
    status: p.get("status"),
    eligibility: p.get("eligibility"),
    teamId: p.get("teamId"),
    slotId: p.get("slotId"),
    roomId: p.get("roomId"),
    seat: p.get("seat"),
    checkedInAt: p.get("checkedInAt"),
  });
});

participantRouter.put("/registration", async (req, res) => {
  const b = body(
    z.object({
      name: z.string().trim().min(1),
      email: z.email(),
      college: z.string().trim().min(1),
      year: z.number().int().min(1).max(8),
      city: z.string().trim().min(1),
      skills: SkillList,
      track: id,
      githubUsername: z.string().trim().optional(),
      photoUrl: uploadUrl.optional(),
    }),
  )(req);
  const { eventId, uid } = mine(req);
  await assertTrack(eventId, b.track);
  await db.runTransaction(async (tx) => {
    const existing = await tx.get(participant(eventId, uid));
    if (existing.get("teamId") && existing.get("track") !== b.track) throw conflict("Your track follows your team");
    const saveEmail = await changeEmailTx(tx, uid, b.email);
    const { email: _email, track: _track, ...profile } = b;
    tx.set(db.collection("users").doc(uid), { ...profile, role: "participant", eventId }, { merge: true });
    saveEmail();
    tx.set(
      participant(eventId, uid),
      {
        name: b.name,
        college: b.college,
        track: b.track,
        status: existing.get("status") ?? "registered",
        registeredAt: existing.get("registeredAt") ?? FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  });
  await runEligibility(eventId, uid);
  await detectDuplicates(eventId);
  await enqueue({
    channel: "app",
    uid,
    template: "registration_confirmed",
    vars: { name: b.name },
    dedupeKey: `registration_${eventId}`,
    eventId,
  });
  res.status(201).json({ registered: true });
});
/** Saves a file on this computer: the request body is the file, `?name=` its original name. */
const UploadFolders = z.enum(["photos", "submissions", "videos", "complaint-evidence"]);
participantRouter.post("/uploads/:folder", async (req, res) => {
  const folder = UploadFolders.parse(req.params.folder);
  res.status(201).json(await saveUpload(req, mine(req).eventId, folder));
});

participantRouter.post("/teams", async (req, res) => {
  const { eventId, uid } = mine(req);
  const b = body(z.object({ name: id, track: id.optional() }))(req);
  res.status(201).json(await createTeam(eventId, uid, b.name, b.track));
});
participantRouter.post("/teams/join", async (req, res) => {
  const { eventId, uid } = mine(req);
  res.json(await joinTeam(eventId, uid, body(z.object({ inviteCode: id }))(req).inviteCode));
});
participantRouter.post("/teams/leave", async (req, res) => {
  const { eventId, uid } = mine(req);
  await leaveTeam(eventId, uid);
  res.status(204).end();
});
participantRouter.post("/teams/withdraw", async (req, res) => {
  const { eventId, uid } = mine(req);
  const p = await participant(eventId, uid).get();
  const teamId = p.get("teamId");
  if (!teamId) throw conflict("Not in a team");
  res.json({
    replacementId: await onWithdraw(
      eventId,
      teamId,
      uid,
      uid,
      body(z.object({ reason: z.string().min(3) }))(req).reason,
    ),
  });
});
participantRouter.post("/team-requests", async (req, res) => {
  const { eventId, uid } = mine(req);
  const b = body(
    z.object({
      type: z.enum(["join", "leave", "replace"]),
      teamId: id,
      reason: z.string().optional(),
    }),
  )(req);
  const [team, p] = await db.getAll(col(eventId, "teams").doc(b.teamId), participant(eventId, uid));
  if (!team!.exists) throw notFound("Team");
  if (b.type === "join") {
    assertCanTakePart(p!);
    if (p!.get("teamId")) throw conflict("You're already in a team");
  } else if (p!.get("teamId") !== b.teamId) throw conflict("You're not in this team");
  const open = await col(eventId, "teamChangeRequests").where("uid", "==", uid).where("teamId", "==", b.teamId).where("status", "==", "pending").count();
  if (open) throw conflict("You already have an open request for this team");
  const ref = await col(eventId, "teamChangeRequests").add({
    ...b,
    uid,
    status: "pending",
    createdAt: FieldValue.serverTimestamp(),
  });
  res.status(201).json({ id: ref.id });
});
/** People without a team who can still join one, best fit first: skills I don't have, then the same track. */
participantRouter.get("/matching", async (req, res) => {
  const { eventId, uid } = mine(req);
  const [meUser, me, free] = await Promise.all([
    db.collection("users").doc(uid).get(),
    participant(eventId, uid).get(),
    col(eventId, "participants")
      .where("teamId", "==", null)
      .where("withdrawnAt", "==", null)
      .where("mergedInto", "==", null)
      .where("status", "!=", "rejected")
      .get(),
  ]);
  const mySkills = new Set(((meUser.get("skills") as string[]) ?? []).map((s) => s.toLowerCase()));
  const others = free.docs.filter((p) => p.id !== uid);
  const users = await db.getAll(...others.map((p) => db.collection("users").doc(p.id)));
  const suggestions = others
    .map((p, i) => {
      const u = users[i]!;
      const skills = (u.get("skills") as string[]) ?? [];
      const missing = skills.filter((s) => !mySkills.has(s.toLowerCase()));
      const sameTrack = p.get("track") === me.get("track");
      return {
        uid: p.id,
        name: p.get("name"),
        college: p.get("college") ?? null,
        city: u.get("city") ?? null,
        track: p.get("track") ?? null,
        skills,
        missing,
        sameTrack,
        score: missing.length * 3 + (sameTrack ? 2 : 0),
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 20);
  res.json({ suggestions });
});

/** Asks someone to connect. If they already asked me, this accepts their request. */
participantRouter.post("/connections", async (req, res) => {
  const { eventId, uid } = mine(req);
  const { toUid } = body(z.object({ toUid: id }))(req);
  if (toUid === uid) throw badRequest("You can't connect with yourself");
  const result = await db.runTransaction(async (tx) => {
    const [other, sent, received] = await tx.getAll(
      participant(eventId, toUid),
      col(eventId, "connections").doc(`${uid}_${toUid}`),
      col(eventId, "connections").doc(`${toUid}_${uid}`),
    );
    if (!other!.exists || other!.get("mergedInto")) throw notFound("Participant");
    if (sent!.get("status") === "accepted" || received!.get("status") === "accepted") throw conflict("You're already connected");
    if (received!.get("status") === "pending") {
      tx.update(received!.ref, { status: "accepted", respondedAt: FieldValue.serverTimestamp() });
      return { id: received!.id, status: "accepted" };
    }
    if (sent!.get("status") === "pending") throw conflict("You already asked this person to connect");
    tx.set(sent!.ref, { fromUid: uid, toUid, status: "pending", createdAt: FieldValue.serverTimestamp() });
    return { id: sent!.id, status: "pending" };
  });
  res.status(201).json(result);
});

participantRouter.post("/connections/:id/respond", async (req, res) => {
  const { eventId, uid } = mine(req);
  const { accept: yes } = body(z.object({ accept: z.boolean() }))(req);
  const status = yes ? "accepted" : "declined";
  await db.runTransaction(async (tx) => {
    const request = await tx.get(col(eventId, "connections").doc(req.params.id));
    if (request.get("toUid") !== uid) throw forbidden();
    if (request.get("status") !== "pending") throw conflict("You already answered this request");
    tx.update(request.ref, { status, respondedAt: FieldValue.serverTimestamp() });
  });
  res.json({ status });
});

participantRouter.post("/teams/:teamId/invitations", async (req, res) => {
  const { eventId, uid } = mine(req);
  const { toUid } = body(z.object({ toUid: id }))(req);
  const requests = col(eventId, "teamChangeRequests");
  const ref = requests.doc();
  const team = await db.runTransaction(async (tx) => {
    const [t, person] = await tx.getAll(col(eventId, "teams").doc(req.params.teamId), participant(eventId, toUid));
    if (!t!.exists) throw notFound("Team");
    if (t!.get("leaderUid") !== uid) throw forbidden("Only the team leader can invite");
    if (t!.get("status") === "locked") throw conflict("Team is locked");
    if (!person!.exists || person!.get("mergedInto") || person!.get("withdrawnAt") || person!.get("status") === "rejected") throw notFound("Participant");
    if (person!.get("teamId")) throw conflict(`${person!.get("name")} is already in a team`);
    const open = await tx.get(requests.where("teamId", "==", t!.id).where("uid", "==", toUid).where("status", "==", "pending"));
    if (!open.empty) throw conflict(`${person!.get("name")} already has an open invitation or request for this team`);
    tx.create(ref, { type: "join", uid: toUid, teamId: t!.id, invitedBy: uid, status: "pending", createdAt: FieldValue.serverTimestamp() });
    return t!;
  });
  await enqueue({
    channel: "app",
    uid: toUid,
    template: "command_reply",
    vars: { reply: `You were invited to join ${team.get("name")}. Open the Team page to respond.` },
    dedupeKey: `team_invite_${ref.id}`,
    eventId,
  });
  res.status(201).json({ id: ref.id });
});

participantRouter.put("/replacement/open", async (req, res) => {
  const { eventId, uid } = mine(req);
  const b = body(
    z.object({ on: z.boolean(), skills: SkillList, availability: z.string().trim().max(100) }),
  )(req);
  await participant(eventId, uid).update({ openToReplacement: b });
  res.json(b);
});
participantRouter.post("/replacements/:id/accept", async (req, res) => {
  const { eventId, uid } = mine(req);
  await accept(eventId, req.params.id, uid);
  res.json({ accepted: true });
});
participantRouter.post("/replacements/:id/decline", async (req, res) => {
  const { eventId, uid } = mine(req);
  await decline(eventId, req.params.id, uid);
  res.json({ declined: true });
});
participantRouter.post("/waitlist/respond", async (req, res) => {
  const { eventId, uid } = mine(req);
  await respondToOffer(eventId, uid, body(z.object({ accept: z.boolean() }))(req).accept);
  res.json({ ok: true });
});

participantRouter.put("/travel", async (req, res) => {
  const { eventId, uid } = mine(req);
  const b = body(
    z.object({
      city: id,
      route: id,
      mode: id,
      departAt: iso,
      arriveAt: iso,
      carpool: z.boolean().default(false),
    }),
  )(req);
  if (new Date(b.arriveAt) <= new Date(b.departAt)) throw badRequest("You must arrive after you depart");
  await col(eventId, "travelPlans")
    .doc(uid)
    .set({
      ...b,
      uid,
      departAt: Timestamp.fromDate(new Date(b.departAt)),
      arriveAt: Timestamp.fromDate(new Date(b.arriveAt)),
      updatedAt: FieldValue.serverTimestamp(),
    });
  await matchTravelCircles(eventId);
  const mineCircle = await col(eventId, "circles").where("members", "array-contains", uid).limit(1).get();
  res.json({ circleId: mineCircle.docs[0]?.id ?? null });
});

participantRouter.post("/circles/:id/messages", async (req, res) => {
  const { eventId, uid } = mine(req);
  const c = col(eventId, "circles").doc(req.params.id);
  const snap = await c.get();
  if (!((snap.get("members") as string[]) ?? []).includes(uid)) throw forbidden();
  const { text } = body(z.object({ text: z.string().trim().min(1).max(1000) }))(req);
  const m = await c
    .collection("messages")
    .add({ uid, text, createdAt: FieldValue.serverTimestamp() });
  res.status(201).json({ id: m.id });
});
participantRouter.post("/slots/:slotId/book", async (req, res) => {
  const { eventId, uid } = mine(req);
  const slot = col(eventId, "slots").doc(req.params.slotId);
  await db.runTransaction(async (tx) => {
    const results = await tx.getAll(slot, participant(eventId, uid));
    const s = results[0]!;
    const p = results[1]!;
    if (!s.exists) throw notFound("Slot");
    if (!p.exists) throw notFound("Participant");
    assertCanTakePart(p);
    if ((s.get("endAt") as Timestamp).toMillis() <= Date.now()) throw conflict("This arrival slot has ended");
    const previous = p.get("slotId") as string | undefined;
    if (previous === slot.id) throw conflict("You already booked this slot");
    if (p.get("checkedInAt")) throw conflict("You're already checked in");
    if ((s.get("booked") ?? 0) >= s.get("capacity")) throw conflict("Slot is full");
    tx.update(slot, { booked: FieldValue.increment(1) });
    if (previous) tx.update(col(eventId, "slots").doc(previous), { booked: FieldValue.increment(-1) });
    const early = ["registered", "eligible", "team_locked"].includes(p.get("status"));
    tx.update(p.ref, { slotId: slot.id, ...(early ? { status: "travel_booked" } : {}) });
  });
  const room = await allotOne(eventId, uid);
  const [booked, roomRow] = await Promise.all([slot.get(), room ? col(eventId, "rooms").doc(room.roomId).get() : null]);
  await enqueue({
    channel: "app",
    uid,
    template: "slot_booked",
    vars: { when: formatWhen(booked.get("startAt")), room: roomRow ? `${roomRow.get("name")}, seat ${room!.seat}` : "not assigned yet" },
    dedupeKey: `slot_${slot.id}`,
    eventId,
  });
  res.json({ slotId: slot.id, room });
});

participantRouter.get("/schedule", async (req, res) => {
  const { eventId, uid } = mine(req);
  const p = await participant(eventId, uid).get();
  const s = await col(eventId, "schedule").orderBy("startAt").get();
  res.json(
    s.docs
      .filter((d) => {
        const a = d.get("audience");
        return (
          a?.type === "all" ||
          (a?.type === "track" && a.ids.includes(p.get("track"))) ||
          (a?.type === "room" && a.ids.includes(p.get("roomId"))) ||
          (a?.type === "team" && a.ids.includes(p.get("teamId")))
        );
      })
      .map(data),
  );
});
participantRouter.get("/problems", async (req, res) => {
  const { eventId, uid } = mine(req);
  const p = await participant(eventId, uid).get();
  const s = await col(eventId, "problems").where("released", "==", true).get();
  res.json(s.docs.filter((d) => d.get("track") === p.get("track")).map(data));
});

participantRouter.post("/announcements/:id/seen", async (req, res) => {
  const { eventId, uid } = mine(req);
  const announcement = await col(eventId, "announcements").doc(req.params.id).get();
  if (!announcement.exists) throw notFound("Announcement");
  await announcement.ref.collection("seen").doc(uid).set({ seenAt: FieldValue.serverTimestamp() });
  res.status(204).end();
});
participantRouter.get("/mentor-slots", async (req, res) => {
  const { eventId } = mine(req);
  const s = await col(eventId, "mentorSlots")
    .where("status", "==", "open")
    .where("startAt", ">", Timestamp.now())
    .orderBy("startAt")
    .limit(50)
    .get();
  res.json(s.docs.map(data));
});
participantRouter.post("/mentor-slots/:id/book", async (req, res) => {
  const { eventId, uid } = mine(req);
  const p = await participant(eventId, uid).get();
  const teamId = p.get("teamId");
  if (!teamId) throw conflict("Join a team first");
  const ref = col(eventId, "mentorSlots").doc(req.params.id);
  const { topic } = body(z.object({ topic: z.string().trim().max(500).optional() }))(req);
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists || s.get("status") !== "open") throw conflict("Slot unavailable");
    if ((s.get("startAt") as Timestamp).toMillis() <= Date.now()) throw conflict("This session has already started");
    const existing = await tx.get(col(eventId, "mentorSlots").where("teamId", "==", teamId));
    if (existing.size >= 3) throw conflict("Team booking limit reached");
    tx.update(ref, {
      teamId,
      bookedBy: uid,
      topic: topic ?? null,
      status: "booked",
      bookedAt: FieldValue.serverTimestamp(),
    });
  });
  res.json({ booked: true });
});
participantRouter.delete("/mentor-slots/:id/book", async (req, res) => {
  const { eventId, uid } = mine(req);
  const ref = col(eventId, "mentorSlots").doc(req.params.id);
  const s = await ref.get();
  if (s.get("bookedBy") !== uid) throw forbidden();
  await ref.update({ teamId: FieldValue.delete(), bookedBy: FieldValue.delete(), topic: FieldValue.delete(), bookedAt: FieldValue.delete(), status: "open" });
  res.status(204).end();
});

participantRouter.post("/progress", async (req, res) => {
  const { eventId, uid } = mine(req);
  const p = await participant(eventId, uid).get();
  if (!p.get("teamId")) throw conflict("Join a team first");
  const { text } = body(z.object({ text: z.string().min(1).max(2000) }))(req);
  const r = await col(eventId, "progress").add({
    teamId: p.get("teamId"),
    uid,
    text,
    createdAt: FieldValue.serverTimestamp(),
  });
  res.status(201).json({ id: r.id });
});
participantRouter.post("/tickets", async (req, res) => {
  const { eventId, uid } = mine(req);
  const b = body(z.object({ text: z.string().min(1).max(2000), roomId: id.optional() }))(req);
  if (b.roomId && !(await col(eventId, "rooms").doc(b.roomId).get()).exists) throw badRequest("Unknown room");
  const r = await col(eventId, "tickets").add({
    ...b,
    createdBy: uid,
    status: "open",
    createdAt: FieldValue.serverTimestamp(),
  });
  res.status(201).json({ id: r.id });
});

participantRouter.post("/submissions", async (req, res) => {
  const { eventId, uid } = mine(req);
  const b = body(
    z.object({
      pptUrl: uploadUrl,
      videoUrl: uploadUrl,
      repo: z.string().trim().min(1).max(200),
      description: z.string().trim().max(1000).optional(),
    }),
  )(req);
  const [event, p] = await Promise.all([getEvent(eventId), participant(eventId, uid).get()]);
  if (event.submissionsLocked || Date.now() > event.deadlines.submission.toMillis())
    throw conflict("Submission deadline passed");
  const teamId = p.get("teamId");
  if (!teamId) throw conflict("Join a team first");
  const root = col(eventId, "submissions").doc(teamId);
  const receiptId = randomBytes(10).toString("hex");
  // One transaction, so two teammates submitting together get versions 1 and 2.
  const { version, members } = await db.runTransaction(async (tx) => {
    const [current, team] = await tx.getAll(root, col(eventId, "teams").doc(teamId));
    const uids = (team!.get("memberUids") as string[] | undefined) ?? [uid];
    const rows = await tx.getAll(...uids.map((m) => participant(eventId, m)));
    const next = Number(current!.get("version") ?? 0) + 1;
    const doc = { ...b, submittedAt: FieldValue.serverTimestamp(), version: next, receiptId, submittedBy: uid };
    tx.set(root, doc);
    tx.set(root.collection("versions").doc(String(next)), doc);
    for (const m of rows) if (m.exists && !["results", "reward_received"].includes(m.get("status"))) tx.update(m.ref, { status: "submitted" });
    return { version: next, members: uids };
  });
  stats.recomputeSoon(eventId);
  await enqueueMany(
    members.map((m) => ({
      channel: "app" as const,
      uid: m,
      template: "submission_receipt",
      vars: { receiptId, version: String(version) },
      dedupeKey: `submission_${receiptId}`,
      eventId,
    })),
  );
  res.status(201).json({ receiptId, version });
});

participantRouter.get("/results", async (req, res) => {
  const { eventId, uid } = mine(req);
  const event = await eventRef(eventId).get();
  if (!event.get("leaderboardVisible")) throw forbidden("Results are not published");
  const p = await participant(eventId, uid).get();
  const [board, scores, rubrics, teams] = await Promise.all([
    col(eventId, "leaderboard").doc("current").get(),
    col(eventId, "scores")
      .where("teamId", "==", p.get("teamId") ?? "_")
      .get(),
    col(eventId, "rubric").get(),
    col(eventId, "teams").get(),
  ]);
  // Only locked (final) scores are shown; the rubric is the one they were given against.
  const myScores = scores.docs.filter((d) => d.get("locked")).map(data);
  const round = (myScores[0] as { round?: string } | undefined)?.round;
  const rubric = rubrics.docs.find((d) => d.id === round) ?? rubrics.docs[0];
  const track = new Map(teams.docs.map((t) => [t.id, t.get("track") ?? null]));
  const lb = board.data();
  res.json({
    teamId: p.get("teamId") ?? null,
    leaderboard: lb ? { ...lb, teams: (lb.teams ?? []).map((t: { teamId: string }) => ({ ...t, track: track.get(t.teamId) ?? null })) } : null,
    rubric: (rubric?.get("criteria") as unknown[]) ?? [],
    myScores,
  });
});
participantRouter.get("/certificates", async (req, res) => {
  const { eventId, uid } = mine(req);
  const s = await db
    .collection("certificates")
    .where("uid", "==", uid)
    .where("eventId", "==", eventId)
    .get();
  res.json(
    s.docs.map((d) => ({ ...data(d), downloadUrl: `/api/public/certificates/${d.id}/pdf` })),
  );
});

participantRouter.get("/rewards", async (req, res) => {
  const { eventId, uid } = mine(req);
  const p = await participant(eventId, uid).get();
  const teamId = p.get("teamId");
  if (!teamId) return res.json([]);
  const s = await col(eventId, "rewards").where("winnerTeamId", "==", teamId).get();
  res.json(s.docs.map(data));
});
participantRouter.post("/rewards/:id/confirm", async (req, res) => {
  const { eventId, uid } = mine(req);
  const ref = col(eventId, "rewards").doc(req.params.id);
  const reward = await ref.get();
  const p = await participant(eventId, uid).get();
  if (!reward.get("winnerTeamId") || reward.get("winnerTeamId") !== p.get("teamId")) throw forbidden();
  if (reward.get("status") !== "delivered") throw conflict("Only a delivered reward can be confirmed");
  await ref.update({
    confirmedAt: FieldValue.serverTimestamp(),
    confirmedBy: uid,
    history: FieldValue.arrayUnion({ at: Timestamp.now(), by: uid, status: "delivered", note: "Receipt confirmed by the winner" }),
  });
  await participant(eventId, uid).update({ status: "reward_received" });
  res.json({ confirmed: true });
});
participantRouter.post("/complaints", async (req, res) => {
  const { eventId, uid } = mine(req);
  const b = body(
    z.object({
      rewardId: id.optional(),
      text: z.string().min(3),
      evidenceUrls: z.array(uploadUrl).max(10).default([]),
    }),
  )(req);
  if (b.rewardId && !(await col(eventId, "rewards").doc(b.rewardId).get()).exists) throw badRequest("Unknown reward");
  const r = await col(eventId, "complaints").add({
    ...b,
    uid,
    status: "open",
    history: [],
    // Organizers have three days to resolve it before it escalates (plan D26).
    deadline: Timestamp.fromMillis(Date.now() + 3 * 86_400_000),
    createdAt: FieldValue.serverTimestamp(),
  });
  res.status(201).json({ id: r.id });
});
participantRouter.post("/ratings", async (req, res) => {
  const { eventId, uid } = mine(req);
  const [event, p] = await Promise.all([getEvent(eventId), participant(eventId, uid).get()]);
  if (!p.get("checkedInAt") || Date.now() < event.endAt.toMillis())
    throw forbidden("Ratings open after the event for checked-in participants");
  const b = body(
    z.object({
      scores: z.record(z.string(), z.number().int().min(1).max(5)),
      text: z.string().max(2000).default(""),
    }),
  )(req);
  await col(eventId, "ratings")
    .doc(uid)
    .create({ ...b, uid, createdAt: FieldValue.serverTimestamp() });
  res.status(201).json({ created: true });
});
participantRouter.get("/community", async (req, res) => {
  const { eventId } = mine(req);
  const s = await db
    .collection("users")
    .where("eventId", "==", eventId)
    .where("communityOptIn", "==", true)
    .limit(50)
    .get();
  const parts = s.empty ? [] : await db.getAll(...s.docs.map((d) => participant(eventId, d.id)));
  const teamIds = [...new Set(parts.map((p) => p.get("teamId") as string | undefined).filter((t): t is string => Boolean(t)))];
  const teams = teamIds.length ? await db.getAll(...teamIds.map((t) => col(eventId, "teams").doc(t))) : [];
  const teamName = new Map(teams.map((t) => [t.id, t.get("name") as string]));
  res.json(
    s.docs.map((d, i) => ({
      uid: d.id,
      name: d.get("name"),
      college: d.get("college") ?? null,
      skills: d.get("skills") ?? [],
      githubUsername: d.get("githubUsername"),
      team: teamName.get(parts[i]?.get("teamId")) ?? null,
    })),
  );
});
participantRouter.put("/community/opt-in", async (req, res) => {
  const { uid } = mine(req);
  const { enabled } = body(z.object({ enabled: z.boolean() }))(req);
  await db.collection("users").doc(uid).update({ communityOptIn: enabled });
  res.json({ enabled });
});

registerPortalRoutes(participantRouter);

participantRouter.use((_req, res) =>
  res.status(404).json({ error: "NOT_FOUND", message: "No such participant route" }),
);

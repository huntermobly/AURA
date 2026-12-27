import { Router } from "express";
import { SubmissionSettingsBody } from "@hackos/shared";
import { writeAudit } from "../../core/audit.js";
import { eventIdOf, param, requireRole } from "../../core/auth.js";
import { col, eventRef, getEvent } from "../../core/events.js";
import { badRequest, forbidden, isoToTs, notFound } from "../../core/http.js";
import { parseBody } from "../../core/validate.js";

// Submissions, admin side (plan D23). Participants submit in Phase 2 (M16).
// Mounted under /api/admin/events/:eventId.

export const submissionsRouter = Router({ mergeParams: true });

/** Judges may only open submissions of teams assigned to them. */
async function assertCanSee(eventId: string, user: NonNullable<Express.Request["user"]>, teamId: string) {
  if (user.role !== "judge") return;
  const a = await col(eventId, "judgeAssignments").doc(user.uid).get();
  if (!(a.get("teamIds") as string[] | undefined)?.includes(teamId)) throw forbidden("This team isn't assigned to you");
}

submissionsRouter.put("/submissions/settings", requireRole("organizer"), async (req, res) => {
  const eventId = eventIdOf(req);
  const body = parseBody(req, SubmissionSettingsBody);
  const update: Record<string, unknown> = {};
  if (body.deadline) update["deadlines.submission"] = isoToTs(body.deadline);
  if (body.locked !== undefined) update.submissionsLocked = body.locked;
  if (!Object.keys(update).length) throw badRequest("Nothing to change");
  await eventRef(eventId).update(update);
  await writeAudit({ eventId, actor: req.user!.uid, action: "submissions.settings", target: eventId, after: body });
  const event = await getEvent(eventId);
  res.json({ deadline: event.deadlines.submission, locked: Boolean(event.submissionsLocked) });
});

submissionsRouter.get("/submissions", requireRole("organizer", "judge"), async (req, res) => {
  const eventId = eventIdOf(req);
  const [subs, teams] = await Promise.all([col(eventId, "submissions").get(), col(eventId, "teams").select("name", "track").get()]);
  const team = new Map(teams.docs.map((t) => [t.id, t]));
  let docs = subs.docs;
  if (req.user!.role === "judge") {
    const a = await col(eventId, "judgeAssignments").doc(req.user!.uid).get();
    const mine = new Set((a.get("teamIds") as string[] | undefined) ?? []);
    docs = docs.filter((d) => mine.has(d.id));
  }
  res.json({
    items: docs.map((d) => ({
      teamId: d.id,
      teamName: team.get(d.id)?.get("name") ?? d.id,
      track: team.get(d.id)?.get("track") ?? null,
      ...d.data(),
    })),
  });
});

submissionsRouter.get("/submissions/:teamId", requireRole("organizer", "judge"), async (req, res) => {
  const eventId = eventIdOf(req);
  const teamId = param(req, "teamId");
  await assertCanSee(eventId, req.user!, teamId);
  const ref = col(eventId, "submissions").doc(teamId);
  const [sub, versions] = await Promise.all([ref.get(), ref.collection("versions").orderBy("version", "desc").get()]);
  if (!sub.exists) throw notFound("Submission");
  res.json({ teamId, ...sub.data(), versions: versions.docs.map((v) => v.data()) });
});

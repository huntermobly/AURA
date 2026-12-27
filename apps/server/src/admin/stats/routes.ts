import { Router } from "express";
import { DOC } from "@aura/shared";
import { db } from "../../core/db.js";
import { eventIdOf, requireRole } from "../../core/auth.js";
import { notFound } from "../../core/http.js";
import { stats } from "../../core/stats.js";

// Live stats (plan D15). The dashboard asks for them every few seconds.

export const statsRouter = Router({ mergeParams: true });

statsRouter.get("/stats", requireRole("organizer"), async (req, res) => {
  const snap = await db.doc(DOC.liveStats(eventIdOf(req))).get();
  if (!snap.exists) throw notFound("Stats");
  res.json(snap.data());
});

statsRouter.post("/stats/recompute", requireRole("organizer"), async (req, res) => {
  const eventId = eventIdOf(req);
  await stats.flushAll();
  await stats.recompute(eventId);
  res.json((await db.doc(DOC.liveStats(eventId)).get()).data());
});

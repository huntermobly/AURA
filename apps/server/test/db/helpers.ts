import request from "supertest";
import { COL } from "@aura/shared";
import { db } from "../../src/core/db.js";
import { createApp } from "../../src/app.js";
import { startSession } from "../../src/core/accounts.js";
import { stats } from "../../src/core/stats.js";

export const api = () => request(createApp());

/** Empties the database. */
export async function resetDatabase() {
  stats.stop();
  await db.wipe();
}

/** Makes an account with this role and signs it in. */
export async function tokenFor(uid: string, account: { role: string; eventId: string }): Promise<string> {
  await db.collection(COL.users).doc(uid).set(account, { merge: true });
  return startSession(uid);
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/** A valid event body for POST /api/admin/events. */
export function eventBody(overrides: Record<string, unknown> = {}) {
  const day = 86_400_000;
  const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
  return {
    name: "Test Hack",
    code: `T${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
    mode: "offline",
    startAt: iso(7 * day),
    endAt: iso(9 * day),
    teamMin: 2,
    teamMax: 4,
    tracks: ["AI", "Open"],
    deadlines: { teamLock: iso(5 * day), submission: iso(8 * day) },
    ...overrides,
  };
}

/** Outbox messages for one person. */
export async function outboxFor(uid: string) {
  const snap = await db.collection(COL.outbox).where("to.uid", "==", uid).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Record<string, unknown> & { id: string });
}

export async function auditFor(eventId: string, action: string) {
  const snap = await db.collection(`events/${eventId}/audit`).where("action", "==", action).get();
  return snap.docs.map((d) => d.data());
}

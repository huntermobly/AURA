// Load test: 300 students sign in and use the student app at the same time.
//
// Usage: `npm run dev` in one terminal (after `npm run seed`), then `npm run load` in
// another. The students it makes are deleted at the end.
import { LOCAL } from "@aura/shared/local";
import { saveAccount, startSession } from "../apps/server/src/core/accounts.js";
import { db, Timestamp } from "../apps/server/src/core/db.js";
import { col } from "../apps/server/src/core/events.js";
import { hashEmail } from "../apps/server/src/core/crypto.js";

const COUNT = 300;
const event = (await db.collection("events").where("code", "==", process.argv[2] ?? LOCAL.eventCode).limit(1).get()).docs[0];
if (!event) {
  console.error("No event with that code. Run `npm run seed` first.");
  process.exit(1);
}
const emails = Array.from({ length: COUNT }, (_, i) => `load${i + 1}@load.test`);
const uids: string[] = [];
const times = new Map<string, number[]>();
let failed = 0;

async function call(token: string, path: string) {
  const start = performance.now();
  const res = await fetch(`${LOCAL.apiUrl}/api/p${path}`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  if (!res?.ok) failed++;
  await res?.arrayBuffer();
  times.set(path, [...(times.get(path) ?? []), performance.now() - start]);
}

try {
  for (const [i, email] of emails.entries()) {
    const uid = await saveAccount(email, { name: `Load Student ${i + 1}`, role: "participant", eventId: event.id });
    uids.push(uid);
    await col(event.id, "participants").doc(uid).set({ name: `Load Student ${i + 1}`, status: "eligible", registeredAt: Timestamp.now(), track: event.get("tracks")[i % event.get("tracks").length] });
  }
  const tokens = await Promise.all(uids.map(startSession));
  const start = performance.now();
  await Promise.all(tokens.map(async (t) => {
    for (const path of ["/me", "/event", "/feed", "/schedule", "/team", "/matching"]) await call(t, path);
  }));
  const seconds = (performance.now() - start) / 1000;
  const total = COUNT * times.size;
  console.log(`${COUNT} students, ${total} requests in ${seconds.toFixed(1)} s (${Math.round(total / seconds)} per second), ${failed} failed`);
  for (const [path, ms] of times) {
    const sorted = ms.sort((a, b) => a - b);
    console.log(`  ${path.padEnd(12)} half within ${Math.round(sorted[sorted.length >> 1]!)} ms, 95% within ${Math.round(sorted[Math.floor(sorted.length * 0.95)]!)} ms`);
  }
} finally {
  const batch = db.batch();
  for (const [i, uid] of uids.entries()) {
    batch.delete(col(event.id, "participants").doc(uid));
    batch.delete(db.collection("users").doc(uid));
    batch.delete(db.collection("uniqueKeys").doc(`email_${hashEmail(emails[i]!)}`));
    for (const s of (await db.collection("sessions").where("uid", "==", uid).get()).docs) batch.delete(s.ref);
  }
  await batch.commit();
}
process.exit(failed ? 1 : 0);

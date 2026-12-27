import { FieldValue, Timestamp, type DocumentSnapshot } from "firebase-admin/firestore";
import { COL } from "@hackos/shared";
import { db } from "../core/firebase.js";
import { wantsMessage } from "../core/prefs.js";
import { stats } from "../core/stats.js";
import { render } from "../core/templates.js";

// Delivers queued messages inside the app. Every message the server queues waits
// in `outbox`; this worker fills in its template and marks it sent, and the
// student app then shows it (GET /api/p/messages). Nothing leaves this computer.

const POLL_MS = 3_000;
const STALE_MS = 2 * 60_000;
const MAX_ATTEMPTS = 5;
const WORKER_ID = `worker-${process.pid}`;

export const retryDelay = (attempts: number) => Math.min(15 * 60_000, 1_000 * 2 ** attempts);

/** Takes a message for this worker, so two workers never deliver the same one. */
export async function claimMessage(doc: DocumentSnapshot, workerId = WORKER_ID) {
  return db.runTransaction(async (tx) => {
    const fresh = await tx.get(doc.ref);
    if (!fresh.exists || fresh.get("status") !== "queued") return false;
    const retryAt = fresh.get("retryAt") as Timestamp | undefined;
    if (retryAt && retryAt.toMillis() > Date.now()) return false;
    tx.update(doc.ref, { status: "sending", lockedBy: workerId, lockedAt: FieldValue.serverTimestamp() });
    return true;
  });
}

/** Puts back messages a stopped worker had taken but not finished. */
export async function recoverStaleLocks(now = Date.now()) {
  const stale = await db
    .collection(COL.outbox)
    .where("status", "==", "sending")
    .where("lockedAt", "<", Timestamp.fromMillis(now - STALE_MS))
    .limit(100)
    .get();
  const writer = db.bulkWriter();
  for (const d of stale.docs) {
    void writer.update(d.ref, { status: "queued", lockedBy: FieldValue.delete(), lockedAt: FieldValue.delete() });
  }
  await writer.close();
  return stale.size;
}

/** The finished text, or null when the person turned this kind of message off. */
async function messageText(doc: DocumentSnapshot): Promise<string | null> {
  const msg = doc.data()!;
  const [user, template] = await db.getAll(
    db.collection(COL.users).doc(msg.to.uid),
    db.collection(COL.templates).doc(msg.template),
  );
  if (!user!.exists) throw new Error("Recipient not found");
  if (!wantsMessage(user!.get("notifications"), msg.template, Number(msg.priority ?? 1), msg.channel)) return null;
  return render((template!.get("body") as string | undefined) ?? msg.vars?.reply ?? msg.template, msg.vars ?? {});
}

/** Delivers waiting messages, emergencies first. Returns how many were sent. */
export async function deliverQueued(limit = 200) {
  await recoverStaleLocks();
  const queued = await db
    .collection(COL.outbox)
    .where("status", "==", "queued")
    .orderBy("priority")
    .orderBy("createdAt")
    .limit(limit)
    .get();
  let sent = 0;
  for (const doc of queued.docs) {
    if (!(await claimMessage(doc))) continue;
    const attempts = Number(doc.get("attempts") ?? 0) + 1;
    const unlock = { lockedBy: FieldValue.delete(), lockedAt: FieldValue.delete(), retryAt: FieldValue.delete() };
    let status: "sent" | "skipped" | "failed" | "queued";
    try {
      const text = await messageText(doc);
      status = text === null ? "skipped" : "sent";
      await doc.ref.update({
        ...unlock,
        status,
        attempts,
        ...(text === null ? { skippedAt: FieldValue.serverTimestamp() } : { text, sentAt: FieldValue.serverTimestamp() }),
      });
    } catch (err) {
      status = attempts >= MAX_ATTEMPTS ? "failed" : "queued";
      await doc.ref.update({
        ...unlock,
        status,
        attempts,
        lastError: err instanceof Error ? err.message : String(err),
        ...(status === "queued" ? { retryAt: Timestamp.fromMillis(Date.now() + retryDelay(attempts)) } : {}),
      });
    }
    if (status === "sent") sent++;
    const eventId = doc.get("eventId") as string | undefined;
    if (eventId && status !== "queued") {
      stats.inc(eventId, "outbox.queued", -1);
      if (status !== "skipped") stats.inc(eventId, `outbox.${status}`);
    }
  }
  return sent;
}

/** Checks for new messages every few seconds. Returns a function that stops it. */
export function startDelivery() {
  let busy = false;
  const run = async () => {
    if (busy) return;
    busy = true;
    try {
      await deliverQueued();
    } catch (err) {
      console.error("[messages] delivery failed", err);
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => void run(), POLL_MS);
  void run();
  return () => clearInterval(timer);
}

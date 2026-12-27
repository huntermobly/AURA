import { eventPath } from "@aura/shared";
import { FieldValue, db, type Transaction, type WriteBatch } from "./db.js";

export interface AuditInput {
  eventId: string;
  /** uid of the person acting, or "system" for jobs. */
  actor: string;
  action: string;
  target: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
}

function auditDoc(a: AuditInput) {
  return {
    actor: a.actor,
    action: a.action,
    target: a.target,
    before: a.before ?? null,
    after: a.after ?? null,
    reason: a.reason ?? null,
    ts: FieldValue.serverTimestamp(),
  };
}

/**
 * Every admin change calls this. Audit rows are only ever added: nothing in the
 * server updates or deletes them.
 * Pass a transaction or batch to write the audit entry atomically with the change.
 */
export async function writeAudit(a: AuditInput, tx?: Transaction | WriteBatch): Promise<void> {
  const ref = db.collection(eventPath(a.eventId, "audit")).doc();
  if (tx) {
    (tx as WriteBatch).create(ref, auditDoc(a));
    return;
  }
  await ref.create(auditDoc(a));
}

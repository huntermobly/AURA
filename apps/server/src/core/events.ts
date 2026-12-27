import { eventPath, type EventSubcollection } from "@aura/shared";
import { db, type DocumentData } from "./db.js";
import { notFound } from "./http.js";

/** The rows of one kind that belong to an event. */
export function col(eventId: string, sub: EventSubcollection) {
  return db.collection(eventPath(eventId, sub));
}

export function eventRef(eventId: string) {
  return db.doc(eventPath(eventId));
}

export async function getEvent(eventId: string): Promise<DocumentData & { id: string }> {
  const snap = await eventRef(eventId).get();
  if (!snap.exists) throw notFound("Event");
  return { id: snap.id, ...snap.data()! };
}

/** All active events (jobs loop over these). */
export async function listEventIds(): Promise<string[]> {
  const snap = await db.collection("events").get();
  return snap.docs.map((d) => d.id);
}

/** Page through a query result: returns rows plus `next` to pass as `after`. */
export function page<T extends { id: string }>(rows: T[], limit: number) {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  return { items, next: hasMore ? items[items.length - 1]!.id : null };
}

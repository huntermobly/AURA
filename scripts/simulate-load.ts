import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { db } from "../apps/server/src/core/firebase.js";

const eventId = process.argv[2] ?? "demo";
const event = db.collection("events").doc(eventId);
const writer = db.bulkWriter();
for (let i = 0; i < 300; i++) {
  const uid = `load-p${String(i + 1).padStart(3, "0")}`;
  writer.set(db.collection("users").doc(uid), { name: `Load Participant ${i + 1}`, role: "participant", eventId, skills: [`skill${i % 8}`] });
  writer.set(event.collection("participants").doc(uid), { name: `Load Participant ${i + 1}`, status: "registered", registeredAt: Timestamp.now(), rosterVersion: 0, track: `track${i % 3}` });
}
await writer.close();
await event.set({ loadSimulation: { participants: 300, writes: 600, estimatedReads: { registration: 4, slotBooking: 3, submission: 4 }, at: FieldValue.serverTimestamp() } }, { merge: true });
console.log(JSON.stringify({ participants: 300, writes: 600 }, null, 2));

import { parse } from "csv-parse/sync";
import { COL, DOC, RegistrationRow, uniqueSkills } from "@aura/shared";
import { FieldValue, db } from "../../core/db.js";
import { emailFields } from "../../core/accounts.js";
import { hashEmail, randomToken } from "../../core/crypto.js";
import { col, getEvent } from "../../core/events.js";

// CSV import of registrations (plan D8). uniqueKeys/email_{hash} is created in
// the same transaction as the user, so the same email can't register twice.

export interface ImportResult {
  created: number;
  teamsCreated: number;
  errors: { row: number; message: string }[];
}

export const splitSkills = (s?: string) =>
  uniqueSkills((s ?? "").split(/[;|]/));

export async function importRegistrations(eventId: string, csv: string): Promise<ImportResult> {
  const event = await getEvent(eventId);
  const records = parse(csv, { columns: true, skip_empty_lines: true, trim: true, bom: true }) as Record<
    string,
    string
  >[];

  const result: ImportResult = { created: 0, teamsCreated: 0, errors: [] };
  const teams = new Map<string, { uids: string[]; track?: string }>();

  for (const [i, raw] of records.entries()) {
    const row = i + 2; // header is line 1
    const parsed = RegistrationRow.safeParse(Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== "")));
    if (!parsed.success) {
      result.errors.push({ row, message: parsed.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ") });
      continue;
    }
    const r = parsed.data;
    if (r.track && !event.tracks.includes(r.track)) {
      result.errors.push({ row, message: `Unknown track "${r.track}"` });
      continue;
    }

    const uid = db.collection(COL.users).doc().id;

    try {
      await db.runTransaction(async (tx) => {
        const emailKey = db.doc(DOC.uniqueKey(hashEmail(r.email)));
        if ((await tx.get(emailKey)).exists) throw new Error("This email is already registered");
        const now = FieldValue.serverTimestamp();

        tx.create(emailKey, { uid, createdAt: now });
        tx.create(db.collection(COL.users).doc(uid), {
          name: r.name,
          ...emailFields(r.email),
          college: r.college,
          year: r.year,
          city: r.city,
          skills: splitSkills(r.skills),
          githubUsername: r.githubUsername,
          role: "participant",
          eventId,
        });
        tx.create(col(eventId, "participants").doc(uid), {
          name: r.name,
          college: r.college,
          registeredAt: now,
          status: "registered",
          track: r.track,
        });
      });
    } catch (err) {
      result.errors.push({ row, message: (err as Error).message });
      continue;
    }
    result.created++;
    if (r.teamName) {
      const t = teams.get(r.teamName) ?? { uids: [], track: r.track };
      t.uids.push(uid);
      teams.set(r.teamName, t);
    }
  }

  for (const [name, t] of teams) {
    const ref = col(eventId, "teams").doc();
    const batch = db.batch();
    batch.create(ref, {
      name,
      inviteCode: randomToken(4).toUpperCase().replace(/[^A-Z0-9]/g, "X").slice(0, 6),
      leaderUid: t.uids[0],
      memberUids: t.uids,
      track: t.track,
      status: "forming",
    });
    for (const uid of t.uids) batch.update(col(eventId, "participants").doc(uid), { teamId: ref.id });
    await batch.commit();
    result.teamsCreated++;
  }
  return result;
}

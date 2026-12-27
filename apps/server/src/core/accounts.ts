import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { COL, DOC, type Role } from "@aura/shared";
import { encrypt, hashEmail, normalizeEmail, randomToken, sha256Hex } from "./crypto.js";
import { db, FieldValue, Timestamp, type DocumentSnapshot, type Transaction } from "./db.js";
import { conflict } from "./http.js";

// Accounts and sign-in, kept in the local database. An account is a row in
// `users`; its role and event are read from there on every request, so a change
// applies at once. uniqueKeys/email_<hash> makes sure an email has one account.

const SESSION_MS = 30 * 86_400_000;
const users = () => db.collection(COL.users);
const sessions = () => db.collection("sessions");
const emailKey = (email: string) => db.doc(DOC.uniqueKey(hashEmail(email)));

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("base64url")}.${(await derive(password, salt, 32)).toString("base64url")}`;
}

export async function passwordMatches(password: string, stored: string | undefined): Promise<boolean> {
  // An unknown email takes as long as a wrong password.
  const [salt, hash] = (stored ?? `${"A".repeat(22)}.${"A".repeat(43)}`).split(".").map((p) => Buffer.from(p, "base64url"));
  const given = await derive(password, salt!, 32);
  return timingSafeEqual(given, hash!) && stored !== undefined;
}

/** The account that uses this email, if any. */
export async function findAccount(email: string): Promise<DocumentSnapshot | null> {
  const key = await emailKey(email).get();
  if (!key.exists) return null;
  const user = await users().doc(key.get("uid")).get();
  return user.exists ? user : null;
}

/** The columns that hold an email. */
export const emailFields = (email: string) => ({ emailHash: hashEmail(email), emailEnc: encrypt(normalizeEmail(email)) });

/**
 * Gives an account this email and frees the one it had. Reads first; call the
 * returned function to add the writes to the transaction.
 */
export async function changeEmailTx(tx: Transaction, uid: string, email: string) {
  const key = emailKey(email);
  const [taken, user] = await tx.getAll(key, users().doc(uid));
  if (taken!.exists && taken!.get("uid") !== uid) throw conflict("That email belongs to another account");
  const oldHash = user!.get("emailHash") as string | undefined;
  const old = oldHash && oldHash !== hashEmail(email) ? await tx.get(db.doc(DOC.uniqueKey(oldHash))) : null;
  return () => {
    tx.set(key, { uid, createdAt: FieldValue.serverTimestamp() }, { merge: true });
    if (old?.get("uid") === uid) tx.delete(old.ref);
    tx.set(users().doc(uid), emailFields(email), { merge: true });
  };
}

/** Creates an account, or updates the one that already has this email. Returns its ID. */
export async function saveAccount(email: string, data: { name?: string; role: Role; eventId: string; passwordHash?: string; [k: string]: unknown }, uid?: string) {
  return db.runTransaction(async (tx) => {
    const key = await tx.get(emailKey(email));
    const id = (key.get("uid") as string | undefined) ?? uid ?? users().doc().id;
    if (!key.exists) tx.create(key.ref, { uid: id, createdAt: FieldValue.serverTimestamp() });
    const isNew = key.exists ? {} : { skills: [], createdAt: FieldValue.serverTimestamp() };
    tx.set(users().doc(id), { ...isNew, ...data, ...emailFields(email) }, { merge: true });
    return id;
  });
}

/** Signs a browser in. Returns the token it sends with every request; only its hash is stored. */
export async function startSession(uid: string): Promise<string> {
  const token = randomToken();
  await sessions().doc(sha256Hex(token)).set({ uid, createdAt: FieldValue.serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + SESSION_MS) });
  return token;
}

/** The account a token belongs to, or null when it is unknown, expired or disabled. */
export async function accountForToken(token: string): Promise<DocumentSnapshot | null> {
  const session = await sessions().doc(sha256Hex(token)).get();
  if (!session.exists || (session.get("expiresAt") as Timestamp).toMillis() < Date.now()) return null;
  const user = await users().doc(session.get("uid")).get();
  return user.exists && !user.get("disabled") ? user : null;
}

export const endSession = (token: string) => sessions().doc(sha256Hex(token)).delete();

/** Signs an account out everywhere. */
export async function endAllSessions(uid: string) {
  const batch = db.batch();
  for (const s of (await sessions().where("uid", "==", uid).get()).docs) batch.delete(s.ref);
  await batch.commit();
}

/** Clears sessions that have run out. */
export async function removeExpired(now = Timestamp.now()) {
  const batch = db.batch();
  for (const s of (await sessions().where("expiresAt", "<", now).get()).docs) batch.delete(s.ref);
  await batch.commit();
}

// The demo accounts share one password. `npm run seed` makes a new one every time and
// the sign-in pages show it, so this is the only password stored as it is.
const testLogin = () => db.collection("testLogins").doc("demo");

export async function makeTestPassword(): Promise<string> {
  const password = `test-${randomBytes(4).toString("hex")}`;
  await testLogin().set({ password });
  return password;
}

/** Null when no demo data is loaded. */
export const testPassword = async (): Promise<string | null> => (await testLogin().get()).get("password") ?? null;

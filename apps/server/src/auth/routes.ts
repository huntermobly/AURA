import { Router } from "express";
import { LinkOpenBody, LinkRequestBody, PasswordLoginBody, type SignInApp } from "@aura/shared";
import { endSession, findAccount, passwordMatches, saveAccount, startSession } from "../core/accounts.js";
import { bearer, requireAuth } from "../core/auth.js";
import { config } from "../core/config.js";
import { decrypt, encrypt, normalizeEmail, randomToken, sha256Hex } from "../core/crypto.js";
import { db, Timestamp, type DocumentSnapshot } from "../core/db.js";
import { getEvent } from "../core/events.js";
import { HttpError } from "../core/http.js";
import { strictLimiter } from "../core/rateLimit.js";
import { parseBody } from "../core/validate.js";

// Sign-in for both apps, mounted at /api/auth: email and password, or a one-time
// link. Everything runs on this computer and sends no email, so the link is
// shown on the sign-in page. Volunteers can also use an event code and PIN
// (admin/staff/routes.ts).

export const authRouter = Router();
const LINK_MS = 15 * 60_000;

/** Stops staff signing in to the student app and the other way round. */
function assertRightApp(account: DocumentSnapshot, app: SignInApp) {
  const isStudent = account.get("role") === "participant";
  if (app === "participant" && !isStudent) throw new HttpError(403, "STAFF_ACCOUNT", "This email belongs to a staff account. Use the admin app.");
  if (app === "admin" && isStudent) throw new HttpError(403, "STUDENT_ACCOUNT", "This email belongs to a student account. Use the student app.");
  if (account.get("disabled")) throw new HttpError(403, "DISABLED", "This account is turned off. Ask an organizer.");
}

authRouter.post("/password", strictLimiter, async (req, res) => {
  const b = parseBody(req, PasswordLoginBody);
  const account = await findAccount(b.email);
  if (!(await passwordMatches(b.password, account?.get("passwordHash")))) throw new HttpError(401, "BAD_LOGIN", "Wrong email or password");
  assertRightApp(account!, b.app);
  res.json({ token: await startSession(account!.id) });
});

authRouter.post("/link", strictLimiter, async (req, res) => {
  const b = parseBody(req, LinkRequestBody);
  const account = await findAccount(b.email);
  if (account) assertRightApp(account, b.app);
  // The link appears on screen, so it must not replace a password.
  if (account?.get("passwordHash")) throw new HttpError(409, "USE_PASSWORD", "This account has a password. Sign in with it.");
  if (!account && b.app === "admin") throw new HttpError(404, "NO_ACCOUNT", "No staff account uses this email. Ask an organizer to add you.");
  if (b.app === "participant") await getEvent(b.eventId ?? "_");
  const token = randomToken();
  await db.collection("loginLinks").doc(sha256Hex(token)).set({
    emailEnc: encrypt(normalizeEmail(b.email)),
    app: b.app,
    eventId: b.eventId,
    expiresAt: Timestamp.fromMillis(Date.now() + LINK_MS),
  });
  res.json({ link: `${b.app === "admin" ? config.adminUrl : config.participantUrl}/login?link=${token}` });
});

/** Opens a link once. A student without an account gets a new one for the event. */
authRouter.post("/link/open", strictLimiter, async (req, res) => {
  const { token } = parseBody(req, LinkOpenBody);
  const link = await db.runTransaction(async (tx) => {
    const l = await tx.get(db.collection("loginLinks").doc(sha256Hex(token)));
    if (l.exists) tx.delete(l.ref);
    return l;
  });
  if (!link.exists || (link.get("expiresAt") as Timestamp).toMillis() < Date.now()) {
    throw new HttpError(401, "BAD_LINK", "This sign-in link was already used or has expired. Get a new one.");
  }
  const email = decrypt(link.get("emailEnc"));
  const account = await findAccount(email);
  if (account) assertRightApp(account, link.get("app"));
  let uid = account?.id;
  if (link.get("app") === "participant") {
    const eventId = link.get("eventId") as string;
    if (account) await account.ref.update({ eventId });
    else uid = await saveAccount(email, { role: "participant", eventId });
  }
  if (!uid) throw new HttpError(404, "NO_ACCOUNT", "No staff account uses this email");
  res.json({ token: await startSession(uid), existing: Boolean(account) });
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json(req.user);
});

authRouter.post("/logout", async (req, res) => {
  const token = bearer(req);
  if (token) await endSession(token);
  res.status(204).end();
});

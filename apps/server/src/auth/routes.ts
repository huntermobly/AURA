import { Router } from "express";
import { PasswordLoginBody, RegisterBody, type SignInApp } from "@aura/shared";
import { endSession, findAccount, hashPassword, passwordMatches, saveAccount, startSession, testPassword } from "../core/accounts.js";
import { bearer, requireAuth } from "../core/auth.js";
import type { DocumentSnapshot } from "../core/db.js";
import { getEvent } from "../core/events.js";
import { HttpError } from "../core/http.js";
import { strictLimiter } from "../core/rateLimit.js";
import { parseBody } from "../core/validate.js";

// Sign-in for both apps, mounted at /api/auth: email and password. Students make
// their own account; organizers add staff on the Staff page. No email is sent, so
// an organizer sets a new password for someone who forgot theirs.

export const authRouter = Router();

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

/** A new student account. An imported student who has no password yet makes one here. */
authRouter.post("/register", strictLimiter, async (req, res) => {
  const b = parseBody(req, RegisterBody);
  await getEvent(b.eventId);
  const passwordHash = await hashPassword(b.password);
  const account = await findAccount(b.email);
  if (account) assertRightApp(account, "participant");
  if (account?.get("passwordHash")) throw new HttpError(409, "ACCOUNT_EXISTS", "This email already has an account. Sign in instead.");
  const uid = await saveAccount(b.email, { role: "participant", eventId: b.eventId, passwordHash });
  res.status(201).json({ token: await startSession(uid) });
});

/** The password of the demo accounts, for the sign-in pages. */
authRouter.get("/test-login", async (_req, res) => {
  res.json({ password: await testPassword() });
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json(req.user);
});

authRouter.post("/logout", async (req, res) => {
  const token = bearer(req);
  if (token) await endSession(token);
  res.status(204).end();
});

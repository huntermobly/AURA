// Makes an account the super admin in the local database. Creates the
// account if it doesn't exist yet. `npm run seed` already makes one.
//
// Usage: npm run superadmin -- <email> <password>
import { PASSWORD_MIN } from "@aura/shared/local";
import { endAllSessions, hashPassword, saveAccount } from "../apps/server/src/core/accounts.js";

const [email, password] = process.argv.slice(2);
if (!email || !password || password.length < PASSWORD_MIN) {
  console.error(`Usage: npm run superadmin -- <email> <password> (at least ${PASSWORD_MIN} characters)`);
  process.exit(1);
}
const uid = await saveAccount(email, {
  name: email.split("@")[0],
  role: "superadmin",
  eventId: "*",
  disabled: false,
  passwordHash: await hashPassword(password),
});
await endAllSessions(uid);
console.log(`${email} is now super admin (uid ${uid}).`);

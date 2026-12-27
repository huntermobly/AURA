// Makes an account the super admin (plan D5) in the local database. Creates the
// account if it doesn't exist yet. `pnpm seed` already makes one.
//
// Usage: pnpm superadmin <email> [password]
import { endAllSessions, hashPassword, saveAccount } from "../apps/server/src/core/accounts.js";

const [email, password] = process.argv.slice(2);
if (!email) {
  console.error("Usage: pnpm superadmin <email> [password]");
  process.exit(1);
}
const uid = await saveAccount(email, {
  name: email.split("@")[0],
  role: "superadmin",
  eventId: "*",
  disabled: false,
  ...(password ? { passwordHash: await hashPassword(password) } : {}),
});
await endAllSessions(uid);
console.log(`${email} is now super admin (uid ${uid}).`);
console.log(password ? "Sign in with the password you gave." : "Sign in with a one-time link on the admin app's sign-in page.");

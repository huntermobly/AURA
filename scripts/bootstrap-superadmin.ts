// Makes an account the super admin (plan D5) in the local database.
// Creates the account if it doesn't exist yet. `pnpm seed` already makes one:
// superadmin@hackos.test.
//
// Usage: pnpm superadmin <email> [password]

import { COL } from "@hackos/shared";
import { encrypt, hashEmail } from "../apps/server/src/core/crypto.js";
import { auth, db } from "../apps/server/src/core/firebase.js";

const email = process.argv[2];
const password = process.argv[3];
if (!email) {
  console.error("Usage: pnpm superadmin <email> [password]");
  process.exit(1);
}

let user;
try {
  user = await auth.getUserByEmail(email);
} catch {
  user = await auth.createUser({ email, password, emailVerified: true });
}
if (password) user = await auth.updateUser(user.uid, { password, emailVerified: true });
await auth.setCustomUserClaims(user.uid, { role: "superadmin", eventId: "*" });
await db.collection(COL.users).doc(user.uid).set(
  {
    name: user.displayName ?? email.split("@")[0],
    role: "superadmin",
    eventId: "*",
    emailHash: hashEmail(email),
    emailEnc: encrypt(email),
    skills: [],
  },
  { merge: true },
);
console.log(`${email} is now super admin (uid ${user.uid}).`);
if (password) console.log("The requested email/password login was set.");
console.log("Sign out and back in for the role to show up in the ID token.");
process.exit(0);

import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { config } from "./config.js";

// The local database and login. config.ts points the Admin SDK at the emulators
// on this computer, so it needs no credentials.
const app = initializeApp({ projectId: config.projectId });

export const auth = getAuth(app);
export const db = getFirestore(app);
db.settings({ ignoreUndefinedProperties: true });

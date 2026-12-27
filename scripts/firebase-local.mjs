// Starts the Firebase CLI for the local database and login. With CI set it skips
// its update check, message of the day and usage reports, so it stays offline.
import process from "node:process";

process.env.CI = "true";
await import("firebase-tools/lib/bin/firebase.js");

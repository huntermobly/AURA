import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { LOCAL } from "@hackos/shared/local";

// The server's settings. AURA runs on this computer only, so there is no .env
// file and nothing to fill in: addresses come from LOCAL, and the keys are made
// on first start (see localKeys.ts).

const isTest = process.env.NODE_ENV === "test" || Boolean(process.env.VITEST);

// The Firebase Admin SDK reads these when it starts. They point it at the local
// emulators, so it needs no account and no credentials.
process.env.FIRESTORE_EMULATOR_HOST = `${LOCAL.firestoreEmulator.host}:${LOCAL.firestoreEmulator.port}`;
process.env.FIREBASE_AUTH_EMULATOR_HOST = `${LOCAL.authEmulator.host}:${LOCAL.authEmulator.port}`;
// Its Google login library otherwise looks for a Google Cloud machine on the network.
process.env.METADATA_SERVER_DETECTION = "none";

export const config = {
  isTest,
  projectId: LOCAL.projectId,
  port: LOCAL.apiPort,
  /** Only this computer can connect. */
  host: "127.0.0.1",
  publicUrl: LOCAL.apiUrl,
  participantAppUrl: LOCAL.participantUrl,
  corsOrigins: [LOCAL.adminUrl, LOCAL.participantUrl] as string[],
  /** Keys and uploaded files. Not in git. Tests use a throwaway folder. */
  dataDir: isTest
    ? join(tmpdir(), `aura-test-${process.pid}`)
    : fileURLToPath(new URL("../../data", import.meta.url)),
};

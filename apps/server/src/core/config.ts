import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { LOCAL } from "@aura/shared/local";

// The server's settings. AURA runs on this computer only, so there is no .env
// file and nothing to fill in: addresses come from LOCAL, and the keys are made
// on first start (see localKeys.ts).
const isTest = process.env.NODE_ENV === "test" || Boolean(process.env.VITEST);

export const config = {
  isTest,
  port: LOCAL.apiPort,
  /** Only this computer can connect. */
  host: "127.0.0.1",
  publicUrl: LOCAL.apiUrl,
  adminUrl: LOCAL.adminUrl,
  participantUrl: LOCAL.participantUrl,
  corsOrigins: [LOCAL.adminUrl, LOCAL.participantUrl] as string[],
  /** The database, keys and uploaded files. Not in git. Tests use a throwaway folder. */
  dataDir: isTest
    ? join(tmpdir(), `aura-test-${process.pid}`)
    : fileURLToPath(new URL("../../data", import.meta.url)),
};

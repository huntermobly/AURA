import { randomBytes } from "node:crypto";
import { existsSync, linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { config } from "./config.js";
import { generateOrganizerKeys } from "./signing.js";

// Three random values this installation needs: one signs digital IDs, one
// encrypts phone numbers and emails in the local database, and one makes the
// lookup hashes. They are made on first start, saved in apps/server/data (not in
// git) and never typed in, shown or sent anywhere. They go with the local
// database: delete both together to start again.

export interface LocalKeys {
  organizerPrivatePem: string;
  /** Raw 65-byte point, base64url: what the scanner and student app verify with. */
  organizerPublicKey: string;
  /** 32 bytes, base64. AES-256-GCM key for phone numbers and emails. */
  dataEncKey: string;
  /** HMAC key for phone/email lookup hashes, so the hashes can't be reversed by guessing. */
  hashKey: string;
}

function generate(): LocalKeys {
  const { privatePem, publicRawB64u } = generateOrganizerKeys();
  return {
    organizerPrivatePem: privatePem,
    organizerPublicKey: publicRawB64u,
    dataEncKey: randomBytes(32).toString("base64"),
    hashKey: randomBytes(32).toString("base64"),
  };
}

function loadOrCreate(): LocalKeys {
  const file = join(config.dataDir, "keys.json");
  if (!existsSync(file)) {
    mkdirSync(config.dataDir, { recursive: true });
    // Write the whole file first, then link it into place: if the server and
    // `pnpm seed` start together, one of them wins and both read the same keys.
    const draft = `${file}.${process.pid}`;
    writeFileSync(draft, JSON.stringify(generate(), null, 2), { mode: 0o600 });
    try {
      linkSync(draft, file);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    } finally {
      rmSync(draft, { force: true });
    }
  }
  return JSON.parse(readFileSync(file, "utf8")) as LocalKeys;
}

let keys: LocalKeys | undefined;

export function localKeys(): LocalKeys {
  return (keys ??= config.isTest ? generate() : loadOrCreate());
}

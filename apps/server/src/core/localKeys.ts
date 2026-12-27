import { randomBytes } from "node:crypto";
import { existsSync, linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { config } from "./config.js";

// Two random values this installation needs: one encrypts emails in the local
// database and one makes the lookup hashes. They are made on first start, saved
// in apps/server/data (not in git) and never typed in, shown or sent anywhere.
// They go with the database: delete both together to start again.

export interface LocalKeys {
  /** 32 bytes, base64. AES-256-GCM key for emails. */
  dataEncKey: string;
  /** HMAC key for email and PIN lookup hashes, so the hashes can't be reversed by guessing. */
  hashKey: string;
}

const generate = (): LocalKeys => ({
  dataEncKey: randomBytes(32).toString("base64"),
  hashKey: randomBytes(32).toString("base64"),
});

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

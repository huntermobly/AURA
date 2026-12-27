// Starts everything AURA needs on this computer: the local database and login,
// the server and both apps. Ctrl+C stops the apps first and gives the database
// time to save, so nothing entered is lost. A second Ctrl+C stops at once.
import { spawn } from "node:child_process";
import process from "node:process";

const DATABASE = "emu";
const COMMANDS = {
  [DATABASE]: [process.execPath, "scripts/firebase-local.mjs", "emulators:start", "--only", "auth,firestore", "--import=./firebase/emulator-data", "--export-on-exit"],
  server: ["pnpm", "--filter", "@hackos/server", "dev"],
  admin: ["pnpm", "--filter", "@hackos/admin", "dev"],
  app: ["pnpm", "--filter", "@hackos/participant", "dev"],
};
const COLOURS = { [DATABASE]: 33, server: 32, admin: 36, app: 35 };
const windows = process.platform === "win32";
const running = new Map();
let stopping = false;

function print(name, stream) {
  let rest = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop();
    for (const line of lines) process.stdout.write(`\u001b[${COLOURS[name]}m[${name}]\u001b[0m ${line}\n`);
  });
}

/** Signals one part. The database's own process saves first and then stops its helpers itself. */
function signal(name, sig) {
  const child = running.get(name);
  if (!child) return;
  try {
    if (windows || (name === DATABASE && sig !== "SIGKILL")) child.kill(sig);
    else process.kill(-child.pid, sig);
  } catch {
    // already stopped
  }
}

function stop() {
  if (stopping) {
    for (const name of running.keys()) signal(name, "SIGKILL");
    return;
  }
  stopping = true;
  console.log("\nStopping. Saving the database…");
  for (const name of running.keys()) if (name !== DATABASE) signal(name, "SIGTERM");
  signal(DATABASE, "SIGINT");
}

for (const [name, [command, ...args]] of Object.entries(COMMANDS)) {
  // Each part gets its own process group, so Ctrl+C reaches only this script.
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], detached: !windows, shell: windows && command === "pnpm" });
  running.set(name, child);
  print(name, child.stdout);
  print(name, child.stderr);
  child.on("error", (err) => console.error(`[${name}] ${err.message}`));
  child.on("close", (code) => {
    running.delete(name);
    if (!stopping) {
      console.error(`[${name}] stopped (code ${code}), so everything else stops too.`);
      process.exitCode = 1;
      stop();
    }
    if (running.size === 0) console.log("Stopped.");
  });
}

// Closing the terminal also ends its output; keep going until the database is saved.
process.stdout.on("error", () => {});
process.stderr.on("error", () => {});
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, stop);

// Starts everything AURA needs on this computer: the server and both apps.
// Ctrl+C stops them all. The database is a file the server saves as it goes, so
// nothing entered is lost.
import { spawn } from "node:child_process";
import process from "node:process";

const PARTS = { server: 32, admin: 36, app: 35 }; // name: terminal colour
const PACKAGE = { server: "@aura/server", admin: "@aura/admin", app: "@aura/participant" };
const windows = process.platform === "win32";
const running = new Map();
let stopping = false;

function print(name, stream) {
  let rest = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop();
    for (const line of lines) process.stdout.write(`\u001b[${PARTS[name]}m[${name}]\u001b[0m ${line}\n`);
  });
}

function signal(child, sig) {
  try {
    if (windows) child.kill(sig);
    else process.kill(-child.pid, sig);
  } catch {
    // already stopped
  }
}

/** The first Ctrl+C asks every part to stop; a second one ends them at once. */
function stop() {
  const sig = stopping ? "SIGKILL" : "SIGTERM";
  if (!stopping) console.log("\nStopping…");
  stopping = true;
  for (const child of running.values()) signal(child, sig);
}

for (const name of Object.keys(PARTS)) {
  // Each part gets its own process group, so Ctrl+C reaches only this script.
  const child = spawn("npm", ["run", "dev", "--silent", "--workspace", PACKAGE[name]], { stdio: ["ignore", "pipe", "pipe"], detached: !windows, shell: windows });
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

process.stdout.on("error", () => {});
process.stderr.on("error", () => {});
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, stop);

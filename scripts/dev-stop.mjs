import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(scriptDir, "..");
const args = process.argv.slice(2);

function readPort(argv) {
  for (let index = 0; index < argv.length; index += 1) {
    if ((argv[index] === "-p" || argv[index] === "--port") && argv[index + 1]) {
      return Number(argv[index + 1]);
    }
  }

  return 3000;
}

const port = readPort(args);

function run(command, argv) {
  try {
    return execFileSync(command, argv, { encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

// Stop the launcher first so it cannot restart the child after it is killed.
run("pkill", ["-9", "-f", "scripts/dev.mjs"]);

const listenerPids = run("lsof", [
  "-nP",
  `-iTCP:${port}`,
  "-sTCP:LISTEN",
  "-t",
])
  .split(/\s+/)
  .filter(Boolean);

for (const pid of new Set(listenerPids)) {
  try {
    process.kill(Number(pid), "SIGKILL");
    console.log(`[dev:stop] Stopped process ${pid} on port ${port}.`);
  } catch {
    // The process may already be gone.
  }
}

const lockFile = path.join(root, ".next", "dev", "lock");
if (existsSync(lockFile)) {
  rmSync(lockFile, { force: true });
}

if (listenerPids.length === 0) {
  console.log(`[dev:stop] No dev server was listening on port ${port}.`);
} else {
  console.log(`[dev:stop] Port ${port} is now free.`);
}

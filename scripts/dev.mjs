import { spawn } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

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

async function serverState() {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health`, {
      signal: AbortSignal.timeout(1_000),
    });

    if (!response.ok) return "occupied";

    const data = await response.json().catch(() => null);
    return data?.service === "jewel-agent" ? "running" : "occupied";
  } catch {
    return "free";
  }
}

const state = await serverState();

if (state === "running") {
  console.log(
    `[dev] Jewel Agent is already running at http://localhost:${port}.`,
  );
  console.log("[dev] Stop it with `npm run dev:stop`, then start again.");
  process.exit(0);
}

if (state === "occupied") {
  console.error(
    `[dev] Port ${port} is already in use by another process. Choose another port with \`npm run dev -- -p <port>\`.`,
  );
  process.exit(1);
}

const lockFile = path.join(root, ".next", "dev", "lock");
if (existsSync(lockFile)) {
  rmSync(lockFile, { force: true });
  console.log("[dev] Removed stale Next dev lock.");
}

const nextBin = path.join(root, "node_modules/next/dist/bin/next");
const preload = path.join(root, "scripts/ignore-dev-sigterm.cjs");
const env = {
  ...process.env,
  NODE_OPTIONS: [process.env.NODE_OPTIONS, `--require ${preload}`]
    .filter(Boolean)
    .join(" "),
};

let child = null;
let stopping = false;
let warnedAboutSigterm = false;

function start() {
  console.log(`[dev] Starting Next.js on http://localhost:${port}`);
  console.log("[dev] Press Ctrl+C or run `npm run dev:stop` to stop.");

  child = spawn(process.execPath, [nextBin, "dev", ...args], {
    cwd: root,
    env,
    stdio: "inherit",
  });

  child.on("exit", (code, signal) => {
    if (stopping) {
      process.exit(0);
    }

    if (signal === "SIGKILL" || code === 137) {
      console.warn(
        "[dev] Next.js was killed by an external SIGKILL. Restarting in 1s...",
      );
      setTimeout(start, 1_000);
      return;
    }

    if (signal === "SIGTERM" || code === 143) {
      console.warn(
        "[dev] Next.js received SIGTERM. Restarting in 1s...",
      );
      setTimeout(start, 1_000);
      return;
    }

    if (code === 0) {
      process.exit(0);
    }

    console.error(`[dev] Next.js exited with code ${code ?? "unknown"}.`);
    process.exit(code ?? 1);
  });
}

process.on("SIGTERM", () => {
  if (!warnedAboutSigterm) {
    warnedAboutSigterm = true;
    console.warn(
      "[dev] Ignoring external SIGTERM. Use Ctrl+C or `npm run dev:stop` to stop.",
    );
  }
});

process.on("SIGINT", () => {
  stopping = true;
  child?.kill("SIGINT");

  setTimeout(() => process.exit(0), 2_000).unref();
});

start();

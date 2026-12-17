import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as pause } from "node:timers/promises";
import { mkdirSync } from "node:fs";
if (
  !/^\/pilot_test_[0-9a-f]{32}$/.test(
    new URL(process.env.DATABASE_URL).pathname,
  )
)
  throw Error("Test DB only");
mkdirSync(".local", { recursive: true });
const children = [];
async function start(args, address) {
  const proc = spawn(process.execPath, args, { stdio: "inherit" });
  children.push(proc);
  for (let attempt = 0; attempt < 45; attempt++) {
    await pause(300);
    if (proc.exitCode !== null)
      throw Error("Test server stopped. Check ports 3210 and 4210.");
    try {
      if ((await fetch(address)).ok && proc.exitCode === null) return;
    } catch {
      continue;
    }
  }
  throw Error("Test server not ready");
}
try {
  await start(
    ["apps/api/dist/apps/api/src/main.js"],
    "http://127.0.0.1:4210/api/v1/catalog",
  );
  await start(
    [
      "apps/web/node_modules/next/dist/bin/next",
      "start",
      "apps/web",
      "-p",
      "3210",
      "-H",
      "127.0.0.1",
    ],
    "http://127.0.0.1:3210/api/v1/catalog",
  );
  if (process.argv.includes("--bench"))
    await import("../tests/catalog-bench.mjs");
  else if (process.argv.includes("--responsive"))
    await import("../tests/responsive.mjs");
  else await import("../tests/browser.mjs");
} finally {
  for (const child of children.reverse()) {
    if (child.exitCode !== null || child.signalCode !== null) continue;
    const closed = once(child, "close");
    child.kill();
    await closed;
  }
}

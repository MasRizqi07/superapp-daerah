import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as pause } from "node:timers/promises";
import { mkdirSync } from "node:fs";
import { createServer } from "node:net";
if (
  !/^\/pilot_test_[0-9a-f]{32}$/.test(
    new URL(process.env.DATABASE_URL).pathname,
  )
)
  throw Error("Test DB only");
mkdirSync(".local", { recursive: true });
for (const port of [4210, 3210]) {
  const probe = createServer();
  probe.listen(port, "127.0.0.1");
  await once(probe, "listening");
  probe.close();
  await once(probe, "close");
}
const children = [];
async function start(args, address) {
  const proc = spawn(process.execPath, args, { stdio: "inherit" });
  children.push(proc);
  const started = Date.now();
  let last = "not listening";
  while (Date.now() - started < 60_000) {
    await pause(300);
    if (proc.exitCode !== null)
      throw Error("Test server stopped. Check ports 3210 and 4210.");
    try {
      const res = await fetch(address, { signal: AbortSignal.timeout(2000) });
      await res.body?.cancel();
      last = "HTTP " + res.status;
      if (res.ok && proc.exitCode === null) {
        console.log(address, "ready in", Date.now() - started, "ms");
        return;
      }
    } catch (error) {
      last = error.message;
    }
  }
  throw Error("Test server not ready: " + address + " " + last);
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

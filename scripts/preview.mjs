import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
const demo = process.env.PILOT_PROTOTYPE === "1";
const keyPath = demo ? ".local/prototype-mfa-key" : ".local/mfa-key";
if (!existsSync(keyPath))
  writeFileSync(keyPath, randomBytes(32).toString("hex"), {
    mode: 0o600,
    flag: "wx",
  });
const children = [
  ["--env-file=.env", "apps/api/dist/apps/api/src/main.js"],
  [
    "apps/web/node_modules/next/dist/bin/next",
    "start",
    "apps/web",
    "-p",
    demo ? "3213" : "3210",
    "-H",
    "127.0.0.1",
  ],
].map((args, index) =>
  spawn(process.execPath, args, {
    stdio: "inherit",
    env:
      index === 0
        ? {
            ...process.env,
            PILOT_MFA_KEY:
              process.env.PILOT_MFA_KEY ?? readFileSync(keyPath, "utf8").trim(),
          }
        : process.env,
  }),
);
for (const child of children)
  child.on("exit", (code) => {
    if (code) process.exitCode = code;
    for (const c of children) if (c.exitCode === null) c.kill();
  });
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => children.forEach((c) => c.kill()));

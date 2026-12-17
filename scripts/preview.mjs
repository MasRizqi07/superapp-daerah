import { spawn } from "node:child_process";
const children = [
  ["--env-file=.env", "apps/api/dist/apps/api/src/main.js"],
  [
    "apps/web/node_modules/next/dist/bin/next",
    "start",
    "apps/web",
    "-p",
    "3210",
    "-H",
    "127.0.0.1",
  ],
].map((args) => spawn(process.execPath, args, { stdio: "inherit" }));
for (const child of children)
  child.on("exit", (code) => {
    if (code) process.exitCode = code;
    for (const c of children) if (c.exitCode === null) c.kill();
  });
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => children.forEach((c) => c.kill()));

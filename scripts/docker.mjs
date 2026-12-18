import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
mkdirSync(".local", { recursive: true });
for (const file of [
  ".local/docker-password",
  ".local/docker-admin",
  ".local/docker-mfa",
])
  if (!existsSync(file))
    writeFileSync(file, randomBytes(32).toString("hex"), {
      mode: 0o600,
      flag: "wx",
    });
process.exitCode =
  spawnSync(
    "docker",
    ["compose", "up", "--build", "-d", "--wait", ...process.argv.slice(2)],
    { stdio: "inherit" },
  ).status ?? 1;

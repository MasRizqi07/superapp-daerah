import pg from "pg";
import { spawnSync } from "node:child_process";
import { randomUUID, randomBytes } from "node:crypto";
const url = new URL(process.env.DATABASE_URL);
if (process.env.PILOT_LOCAL !== "1" || url.hostname !== "127.0.0.1")
  throw Error("Local only");
const admin = new pg.Client({ connectionString: url.href });
process.env.PILOT_MFA_KEY = randomBytes(32).toString("hex");
await admin.connect();
const name = "pilot_test_" + randomUUID().replaceAll("-", "");
await admin.query("CREATE DATABASE " + name);
url.pathname = "/" + name;
try {
  const steps = [
    ["scripts/db.mjs"],
    process.argv.includes("--browser") || process.argv.includes("--bench")
      ? ["scripts/e2e.mjs", ...process.argv.slice(2)]
      : ["--import", "tsx", "--test", "tests/commerce.test.ts"],
  ];
  if (process.argv.includes("--restore")) steps.push(["scripts/restore.mjs"]);
  for (const args of steps) {
    const r = spawnSync(process.execPath, args, {
      stdio: "inherit",
      env: { ...process.env, DATABASE_URL: url.href },
    });
    if (r.status !== 0) {
      process.exitCode = 1;
      break;
    }
  }
} finally {
  await admin.query("DROP DATABASE " + name);
  await admin.end();
}

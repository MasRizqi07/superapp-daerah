import { readFileSync, existsSync } from "node:fs";
if (existsSync("/run/secrets/mfa_key"))
  process.env.PILOT_MFA_KEY = readFileSync(
    "/run/secrets/mfa_key",
    "utf8",
  ).trim();
const password = readFileSync("/run/secrets/db_password", "utf8").trim();
process.env.DATABASE_URL =
  "postgres://pilot:" + encodeURIComponent(password) + "@db:5432/pasarloka";

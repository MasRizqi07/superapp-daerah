import { readFileSync } from "node:fs";
const password = readFileSync("/run/secrets/db_password", "utf8").trim();
process.env.DATABASE_URL =
  "postgres://pilot:" + encodeURIComponent(password) + "@db:5432/pasarloka";

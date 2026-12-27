import pg from "pg";
import { readFileSync } from "node:fs";
const mode = (process.env.PILOT_ENV ?? "local").trim().toLowerCase();
if (!process.env.DATABASE_URL) throw Error("DATABASE_URL required");
const dbHost = new URL(process.env.DATABASE_URL).hostname;
if (
  mode === "local" &&
  (process.env.PILOT_LOCAL !== "1" ||
    dbHost !== (process.env.PILOT_COMPOSE === "1" ? "db" : "127.0.0.1"))
)
  throw Error("Local database required");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  await db.query("BEGIN");
  await db.query(
    "CREATE TABLE IF NOT EXISTS pilot_migrations(version text PRIMARY KEY)",
  );
  await db.query("LOCK TABLE pilot_migrations IN EXCLUSIVE MODE");
  for (const version of [
    "001",
    "002",
    "003",
    "004",
    "005",
    "006",
    "007",
    "008",
    "009",
    "010",
  ]) {
    if (
      !(
        await db.query(
          "select version from pilot_migrations where version=$1",
          [version],
        )
      ).rowCount
    ) {
      await db.query(
        readFileSync("packages/database/" + version + ".sql", "utf8"),
      );
      await db.query("insert into pilot_migrations values($1)", [version]);
    }
  }
  await db.query("COMMIT");
} finally {
  await db.end();
}

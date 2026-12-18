import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import pg from "pg";

const url = new URL(process.env.DATABASE_URL);
if (process.env.PILOT_LOCAL !== "1" || url.hostname !== "127.0.0.1")
  throw Error("Local prototype only");
mkdirSync(".local", { recursive: true });
const marker = ".local/prototype-db";
if (!existsSync(marker))
  writeFileSync(marker, "pilot_demo_" + randomUUID().replaceAll("-", ""), {
    flag: "wx",
  });
const name = readFileSync(marker, "utf8").trim();
if (!/^pilot_demo_[0-9a-f]{32}$/.test(name)) throw Error("Invalid demo name");
const admin = new pg.Client({ connectionString: url.href });
await admin.connect();
try {
  if (
    !(await admin.query("SELECT 1 FROM pg_database WHERE datname=$1", [name]))
      .rowCount
  )
    await admin.query("CREATE DATABASE " + name);
} finally {
  await admin.end();
}
url.pathname = "/" + name;
process.env.DATABASE_URL = url.href;
process.env.PILOT_PROTOTYPE = "1";
const migration = spawnSync(process.execPath, ["scripts/db.mjs"], {
  stdio: "inherit",
});
if (migration.status !== 0) throw Error("Prototype migration failed");
const db = new pg.Client({ connectionString: url.href });
await db.connect();
try {
  await db.query("BEGIN");
  await db.query("LOCK TABLE products IN SHARE ROW EXCLUSIVE MODE");
  await db.query(`
    WITH added AS (
      INSERT INTO products(store_id,name,category,unit,price,preorder_days)
      SELECT 1, 'Contoh panen '||n,'Hasil bumi','1 kg',10000+n*500,1+n%7
      FROM generate_series(1,20) n
      WHERE NOT EXISTS (SELECT 1 FROM products WHERE store_id=1 AND name='Contoh panen '||n)
      RETURNING id
    )
    INSERT INTO inventory(product_id,on_hand) SELECT id,12 FROM added`);
  await db.query("COMMIT");
} finally {
  await db.end();
}
if (process.argv[2] === "operator") {
  const run = spawnSync(
    process.execPath,
    ["scripts/operator.mjs", ...process.argv.slice(3)],
    { stdio: "inherit" },
  );
  process.exitCode = run.status ?? 1;
} else {
  console.log("Prototipe lokal dengan data contoh · http://localhost:3213");
  await import("./preview.mjs");
}

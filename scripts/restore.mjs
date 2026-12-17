import pg from "pg";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const url = new URL(process.env.DATABASE_URL);
assert.equal(process.env.PILOT_LOCAL, "1");
assert.equal(url.hostname, "127.0.0.1");
assert.match(url.pathname, /^\/pilot_test_[0-9a-f]{32}$/);
const source = new pg.Client({ connectionString: url.href });
const name = "pilot_restore_" + randomUUID().replaceAll("-", "");
const target = new URL(url);
target.pathname = "/" + name;
const restored = new pg.Client({ connectionString: target.href });
function run(tool, args, input) {
  const bin =
    process.platform === "win32"
      ? join(process.env.ProgramFiles, "PostgreSQL", "18", "bin", tool + ".exe")
      : tool;
  const result = spawnSync(bin, args, {
    input,
    env: {
      ...process.env,
      PGHOST: url.hostname,
      PGPORT: url.port || "5432",
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
    },
    timeout: 60000,
    maxBuffer: 16777216,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw Error(tool + " failed: " + result.stderr.toString());
  return result.stdout;
}
async function snapshot(client) {
  const tables = await client.query(
    "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
  );
  const data = {};
  for (const { tablename } of tables.rows) {
    const table = pg.escapeIdentifier(tablename);
    data[tablename] = (
      await client.query(
        "SELECT count(*)::int n,md5(string_agg(to_jsonb(t)::text,chr(10) ORDER BY to_jsonb(t)::text)) digest FROM public." +
          table +
          " t",
      )
    ).rows[0];
  }
  return data;
}
await source.connect();
try {
  const before = await snapshot(source);
  assert.ok(
    before.orders.n && before.ledger_lines.n && before.cashier_requests.n,
  );
  const archive = run("pg_dump", [
    "-Fc",
    "--no-acl",
    "-d",
    url.pathname.slice(1),
  ]);
  await source.query("CREATE DATABASE " + name);
  try {
    run(
      "pg_restore",
      ["--single-transaction", "--no-owner", "-d", name],
      archive,
    );
    await restored.connect();
    const after = await snapshot(restored);
    assert.deepEqual(after, before);
    console.log(
      "Restore verified",
      Object.keys(after).length,
      "tables,",
      after.orders.n,
      "orders,",
      after.ledger_lines.n,
      "ledger lines",
    );
  } finally {
    await restored.end();
    await source.query("DROP DATABASE " + name);
  }
} finally {
  await source.end();
}

import { request } from "playwright";
import assert from "node:assert/strict";
import pg from "pg";
if (
  !/^\/pilot_test_[0-9a-f]{32}$/.test(
    new URL(process.env.DATABASE_URL).pathname,
  )
)
  throw Error("Test DB only");
const count = 1000,
  concurrency = 20;
const durations = [];
let failures = 0;
const start = performance.now();
await Promise.all(
  Array.from({ length: concurrency }, async () => {
    for (let i = 0; i < count / concurrency; i++) {
      const before = performance.now();
      try {
        const res = await fetch("http://127.0.0.1:3210/api/v1/catalog", {
          signal: AbortSignal.timeout(10000),
        });
        const data = await res.json();
        if (!res.ok || !Array.isArray(data) || data.length !== 8)
          throw Error("Invalid catalog");
        durations.push(performance.now() - before);
      } catch {
        failures++;
      }
    }
  }),
);
const seconds = (performance.now() - start) / 1000;
durations.sort((a, b) => a - b);
const percentile = (q) => durations[Math.ceil(q * durations.length) - 1];
console.log({
  count,
  concurrency,
  failures,
  successPerSecond: durations.length / seconds,
  p50ms: percentile(0.5),
  p95ms: percentile(0.95),
  p99ms: percentile(0.99),
});
if (failures) process.exitCode = 1;

const api = "http://127.0.0.1:3210/api/v1/";
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const clients = [];
try {
  for (let i = 0; i < concurrency; i++) {
    const client = await request.newContext({
      baseURL: api,
      extraHTTPHeaders: { "x-pilot": "local" },
      timeout: 15000,
    });
    clients.push(client);
    const session = await client.post("session", { data: {} });
    assert.equal(session.status(), 201);
  }
  assert.equal(
    (await db.query("SELECT count(*)::int n FROM sessions")).rows[0].n,
    concurrency,
  );
  const started = performance.now();
  const results = await Promise.allSettled(
    clients.map(async (client) => {
      const sales = [];
      for (let i = 0; i < 5; i++) {
        const res = await client.post("checkout", {
          headers: { "idempotency-key": crypto.randomUUID() },
          data: {
            channel: "ONLINE",
            items: [{ id: 1, qty: 1 }],
            expected: 68000,
          },
        });
        if (res.status() === 201) sales.push(1);
        else {
          assert.equal(res.status(), 409);
          assert.match((await res.json()).message, /Stok berubah/);
          sales.push(0);
        }
      }
      return sales;
    }),
  );
  const elapsed = performance.now() - started;
  const sales = results.flatMap((r) => {
    if (r.status === "rejected") throw r.reason;
    return r.value;
  });
  const accepted = sales.filter(Boolean).length;
  assert.equal(accepted, 32);
  const row = (
    await db.query(
      "SELECT on_hand,reserved,allocated,(SELECT count(*)::int FROM orders WHERE status='PENDING') orders FROM inventory WHERE product_id=1",
    )
  ).rows[0];
  assert.deepEqual(row, {
    on_hand: 32,
    reserved: 32,
    allocated: 0,
    orders: 32,
  });
  console.log({
    checkoutRequests: sales.length,
    accepted,
    stockConflicts: sales.length - accepted,
    concurrency,
    elapsedMs: elapsed,
  });
} finally {
  await Promise.all(clients.map((client) => client.dispose()));
  await db.end();
}

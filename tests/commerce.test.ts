import {
  cashierSummary,
  ledgerCsv,
  manage,
  summary,
} from "../packages/modules/merchant";
import { buyerOrders, historyQuery } from "../packages/modules/order-history";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  createOrder as submit,
  change as transition,
  dispatch,
  runWorkerCycle,
  pool,
  Conflict,
  transaction,
} from "../packages/modules/commerce";
const user = randomUUID();
const createOrder = (id: string, data: Parameters<typeof submit>[1]) =>
  submit(id, data, user);
const change = (id: string, action: Parameters<typeof transition>[1]) =>
  transition(id, action, user);
const sku = 100000 + Math.floor(Math.random() * 10000000);
const input = {
  channel: "ONLINE" as const,
  items: [{ id: sku, qty: 1 }],
  expected: 500,
};
after(() => pool.end());
test("Inventory, POS and financial invariants on PostgreSQL", async (t) => {
  await pool.query("INSERT INTO users(id) VALUES($1)", [user]);
  await pool.query("INSERT INTO memberships VALUES($1,1,'CASHIER')", [user]);
  await pool.query(
    "INSERT INTO products(id,store_id,name,category,unit,price) VALUES($1,1,'Test','Test','unit',500)",
    [sku],
  );
  await pool.query("INSERT INTO inventory VALUES($1,101)", [sku]);
  const id = randomUUID();
  await t.test("same checkout key is applied only once", async () => {
    await Promise.all(Array.from({ length: 15 }, () => createOrder(id, input)));
    await assert.rejects(
      createOrder(id, { ...input, expected: 999 }),
      Conflict,
    );
  });
  await t.test(
    "1000 online and POS attempts compete for 100 remaining units",
    async () => {
      const results = await Promise.allSettled(
        Array.from({ length: 1000 }, (_, n) =>
          createOrder(
            randomUUID(),
            n % 2 ? input : { ...input, channel: "POS", cash: 500 },
          ),
        ),
      );
      assert.equal(results.filter((r) => r.status === "fulfilled").length, 100);
      for (const r of results)
        if (r.status === "rejected") assert.ok(r.reason instanceof Conflict);
      const stock = (
        await pool.query(
          "SELECT on_hand-reserved-allocated available FROM inventory WHERE product_id=$1",
          [sku],
        )
      ).rows[0];
      assert.equal(stock.available, 0);
    },
  );
  await t.test("100 payment replays, pickup, dispute and refund", async () => {
    await Promise.all(Array.from({ length: 100 }, () => change(id, "pay")));
    await change(id, "pickup");
    await assert.rejects(change(id, "release"), Conflict);
    await change(id, "dispute");
    await assert.rejects(change(id, "release"), Conflict);
    await change(id, "refund");
    await change(id, "refund");
    const j = await pool.query(
      "SELECT sum(amount)::int total,count(*)::int lines FROM ledger_lines l JOIN journal_entries j ON l.journal_id=j.id WHERE j.order_id=$1",
      [id],
    );
    assert.deepEqual(j.rows[0], { total: 0, lines: 4 });
    await assert.rejects(
      transaction(async (db) => {
        await db.query(
          "INSERT INTO journal_entries(order_id,event) VALUES($1,'broken')",
          [id],
        );
      }),
      /Unbalanced/,
    );
  });
  await t.test("rollback and expiration", async () => {
    await assert.rejects(
      createOrder(randomUUID(), {
        ...input,
        expected: 68500,
        items: [{ id: 1, qty: 1 }, ...input.items],
      }),
      Conflict,
    );
    const exp = randomUUID();
    await createOrder(exp, {
      ...input,
      items: [{ id: 1, qty: 1 }],
      expected: 68000,
    });
    await pool.query(
      "UPDATE orders SET expires_at=now()-interval '5 seconds' WHERE id=$1",
      [exp],
    );
    await assert.rejects(change(exp, "pay"), Conflict);
    await dispatch();
    assert.equal(
      (await pool.query("SELECT status FROM orders WHERE id=$1", [exp])).rows[0]
        .status,
      "EXPIRED",
    );
    assert.equal(
      (await pool.query("SELECT reserved FROM inventory WHERE product_id=1"))
        .rows[0].reserved,
      0,
    );
  });
});

test("cashier request lifecycle and concurrent approvals", async () => {
  const owner = randomUUID(),
    other = randomUUID(),
    staff = randomUUID();
  await pool.query("INSERT INTO users(id) VALUES ($1),($2),($3)", [
    owner,
    other,
    staff,
  ]);
  const register = (user: string) =>
    manage(user, randomUUID(), {
      type: "store",
      name: "Kios",
      district: "Glagah",
    });
  const store = (await register(owner)).id;
  await register(other);
  const apply = async () =>
    (await manage(staff, randomUUID(), { type: "apply", name: "Ayu", store }))
      .id;
  const decide = (request: string, type = "approve", actor = owner) =>
    manage(actor, randomUUID(), { type, request });
  const expired = await apply();
  await pool.query("UPDATE cashier_requests SET expires_at=now() WHERE id=$1", [
    expired,
  ]);
  await assert.rejects(decide(expired), Conflict);
  const denied = await apply();
  await decide(denied, "deny");
  await assert.rejects(decide(denied), Conflict);
  const request = await apply();
  await assert.rejects(decide(request, "approve", other), Conflict);
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, () => decide(request)),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await summary(store)).staff[0].active, true);
  const item = {
    type: "product",
    name: "Serai",
    unit: "ikat",
    category: "Hasil bumi",
    price: 500,
    bulk: 450,
    min: 2,
    stock: 10,
  };
  await assert.rejects(manage(staff, randomUUID(), item), /pemilik/);
  const product = (await manage(owner, randomUUID(), item)).id;
  await assert.rejects(
    manage(staff, randomUUID(), {
      type: "adjust",
      product,
      delta: 1,
      reason: "stok",
    }),
    /pemilik/,
  );
  const sale = () =>
    submit(
      randomUUID(),
      {
        channel: "POS",
        items: [{ id: product, qty: 1 }],
        expected: 500,
        cash: 500,
      },
      staff,
    );
  await sale();
  const sales = (await summary(store)).sales;
  assert.equal(sales.length, 7);
  assert.equal(sales[6].amount, "500");
  assert.equal(sales[0].amount, "0");
  await assert.rejects(decide(request, "revoke", other), Conflict);
  await decide(request, "revoke");
  await assert.rejects(sale(), /Akses kasir/);
  assert.deepEqual((await summary(store)).staff, []);
});

test("courier delivery, PIN handover, 24h settlement, concurrent payouts, shifts, and operator mediation", async () => {
  const owner = randomUUID(),
    buyer = randomUUID(),
    operator = randomUUID();
  await pool.query("INSERT INTO users(id) VALUES ($1),($2),($3)", [
    owner,
    buyer,
    operator,
  ]);
  await pool.query("INSERT INTO passkeys VALUES ($1,$2,$3,0)", [
    "pk-" + operator,
    operator,
    Buffer.from([1, 2, 3, 4]),
  ]);
  await pool.query("INSERT INTO operators(user_id) VALUES ($1)", [operator]);

  const store = (
    await manage(owner, randomUUID(), {
      type: "store",
      name: "Dapur Blambangan",
      district: "Rogojampi",
    })
  ).id;

  const prod = (
    await manage(owner, randomUUID(), {
      type: "product",
      name: "Pecel Pitik Kemasan",
      unit: "porsi",
      category: "Hasil bumi",
      price: 25000,
      bulk: 22000,
      min: 5,
      stock: 20,
      preorderDays: 2,
    })
  ).id;

  // Archive product blocks new orders; re-activating restores ordering
  await manage(owner, randomUUID(), {
    type: "update_product",
    product: prod,
    name: "Pecel Pitik Kemasan",
    unit: "porsi",
    category: "Hasil bumi",
    price: 25000,
    bulk: 22000,
    min: 5,
    preorderDays: 2,
    active: false,
  });
  await assert.rejects(
    submit(
      randomUUID(),
      { channel: "ONLINE", items: [{ id: prod, qty: 1 }], expected: 25000 },
      buyer,
    ),
    /tidak aktif/,
  );
  await manage(owner, randomUUID(), {
    type: "update_product",
    product: prod,
    name: "Pecel Pitik Spesial",
    unit: "porsi",
    category: "Hasil bumi",
    price: 30000,
    bulk: 27000,
    min: 4,
    preorderDays: 1,
    active: true,
  });

  // POS Shift open, cash sale, and exact drawer reconciliation
  await manage(owner, randomUUID(), {
    type: "shift_open",
    openingCash: 100000,
    note: "Shift pagi",
  });
  await assert.rejects(
    manage(owner, randomUUID(), { type: "shift_open", openingCash: 50000 }),
    Conflict,
  );
  await submit(
    randomUUID(),
    {
      channel: "POS",
      items: [{ id: prod, qty: 1 }],
      expected: 30000,
      cash: 50000,
    },
    owner,
  );
  const shiftId = (await summary(store)).shift.active.id;
  const closedShift = await manage(owner, randomUUID(), {
    type: "shift_close",
    shiftId,
    closingCash: 130000,
    note: "Pas",
  });
  assert.equal(closedShift.expectedCash, 130000);
  assert.equal(closedShift.variance, 0);
  const nextShift = randomUUID();
  await manage(owner, nextShift, { type: "shift_open", openingCash: 0 });
  assert.deepEqual(
    await manage(owner, randomUUID(), {
      type: "shift_close",
      shiftId,
      closingCash: 130000,
    }),
    closedShift,
  );
  await assert.rejects(
    manage(owner, randomUUID(), {
      type: "shift_close",
      shiftId,
      closingCash: 150000,
    }),
    Conflict,
  );
  assert.equal((await summary(store)).shift.active.id, nextShift);
  await manage(owner, randomUUID(), {
    type: "shift_close",
    shiftId: nextShift,
    closingCash: 0,
  });

  // Online courier order across districts (+14000 shipping) + merchant PIN pickup
  const courierOrder = randomUUID();
  await submit(
    courierOrder,
    {
      channel: "ONLINE",
      items: [{ id: prod, qty: 1 }],
      expected: 44000,
      fulfillment: "COURIER",
      deliveryDistrict: "Licin",
      deliveryAddress: "Dusun Krajan RT 02 RW 01",
      paymentMethod: "VA",
      note: "Titip di teras",
    },
    buyer,
  );
  await transition(courierOrder, "pay", buyer);
  const pin = (
    await pool.query("SELECT pickup_code FROM orders WHERE id=$1", [
      courierOrder,
    ])
  ).rows[0].pickup_code;
  assert.match(pin, /^[0-9]{6}$/);
  await assert.rejects(
    transition(courierOrder, "pickup", owner, {
      pin: pin === "000000" ? "111111" : "000000",
    }),
    Conflict,
  );
  await transition(courierOrder, "pickup", owner, { pin });
  await assert.rejects(transition(courierOrder, "release", owner), Conflict);

  // Mature past 24h cooling-off window -> worker dispatch auto-settles
  await pool.query(
    "UPDATE orders SET delivered_at=now()-interval '25 hours' WHERE id=$1",
    [courierOrder],
  );
  await assert.rejects(transition(courierOrder, "dispute", buyer), /24 jam/);
  await dispatch();
  const settledRow = (
    await pool.query("SELECT status,settled_at FROM orders WHERE id=$1", [
      courierOrder,
    ])
  ).rows[0];
  assert.equal(settledRow.status, "SETTLED");
  assert.ok(settledRow.settled_at);

  // 20 concurrent payout attempts for full 44000 balance -> exactly 1 succeeds
  const payoutAttempts = await Promise.allSettled(
    Array.from({ length: 20 }, () =>
      manage(owner, randomUUID(), {
        type: "payout",
        amount: 44000,
        destination: "Bank Jatim 0091234567",
      }),
    ),
  );
  assert.equal(
    payoutAttempts.filter((r) => r.status === "fulfilled").length,
    1,
  );
  const stSummary = await summary(store);
  assert.equal(stSummary.wallet?.availablePayout, "0");
  assert.equal(stSummary.wallet?.paidOut, "44000");

  // Operator independent dispute mediation + append-only triggers + CSV ledger
  const disputedOrder = randomUUID();
  await submit(
    disputedOrder,
    { channel: "ONLINE", items: [{ id: prod, qty: 1 }], expected: 30000 },
    buyer,
  );
  await transition(disputedOrder, "pay", buyer);
  await transition(disputedOrder, "pickup", buyer);
  await transition(disputedOrder, "dispute", buyer, {
    reason: "Kemasan penyok saat perjalanan",
  });
  await assert.rejects(transition(disputedOrder, "release", owner), Conflict);
  await transition(disputedOrder, "release", operator, {
    note: "Bukti serah terima utuh, dana diteruskan ke penjual",
  });
  assert.equal(
    (await pool.query("SELECT status FROM orders WHERE id=$1", [disputedOrder]))
      .rows[0].status,
    "SETTLED",
  );

  const csv = await ledgerCsv(store);
  assert.ok(csv.includes("MERCHANT_SETTLED") && csv.includes("Waktu WIB"));

  await assert.rejects(
    pool.query("DELETE FROM store_payouts WHERE store_id=$1", [store]),
    /Append only/,
  );
  await assert.rejects(
    pool.query("DELETE FROM audit_logs WHERE store_id=$1", [store]),
    /Append only/,
  );
});

test("paid handovers stay visible behind 25 newer unpaid orders", async () => {
  const buyer = randomUUID();
  await pool.query("INSERT INTO users(id) VALUES($1)", [buyer]);
  const buy = () =>
    submit(
      randomUUID(),
      { channel: "ONLINE", items: [{ id: 2, qty: 1 }], expected: 19500 },
      buyer,
    );
  const first = await buy();
  await transition(first.id, "pay", buyer);
  await Promise.all(Array.from({ length: 25 }, buy));
  const queue = await cashierSummary(2);
  assert.deepEqual(
    queue.incomingOrders.map((o) => o.id),
    [first.id],
  );
  assert.equal((await summary(2)).incomingOrders[0].id, first.id);
  await pool.query("UPDATE orders SET created_at=now() WHERE user_id=$1", [
    buyer,
  ]);
  const all = await buyerOrders(buyer, historyQuery.parse({}));
  assert.equal(all.length, 26);
  const page = await buyerOrders(
    buyer,
    historyQuery.parse({ limit: "10", view: "active" }),
  );
  const next = await buyerOrders(
    buyer,
    historyQuery.parse({ before: page.at(-1).id }),
  );
  assert.deepEqual([...page, ...next], all);
  assert.deepEqual(
    await buyerOrders(user, historyQuery.parse({ before: first.id })),
    [],
  );
  assert.deepEqual(
    await buyerOrders(buyer, historyQuery.parse({ view: "completed" })),
    [],
  );
  assert.equal(historyQuery.safeParse({ limit: "51" }).success, false);
});

test("payout replays must match the original amount and destination", async () => {
  const owner = randomUUID();
  const key = randomUUID();
  await pool.query("INSERT INTO users(id) VALUES($1)", [owner]);
  await pool.query("INSERT INTO memberships VALUES($1,3,'OWNER')", [owner]);
  const order = await submit(
    randomUUID(),
    { channel: "ONLINE", items: [{ id: 4, qty: 1 }], expected: 32000 },
    owner,
  );
  await transition(order.id, "pay", owner);
  await transition(order.id, "pickup", owner);
  await pool.query(
    "UPDATE orders SET delivered_at=now()-interval '25 hours' WHERE id=$1",
    [order.id],
  );
  await dispatch();
  const data = { type: "payout", amount: 10000, destination: "Rekening uji" };
  const paid = await manage(owner, key, data);
  await assert.rejects(
    manage(owner, key, { ...data, amount: 20000 }),
    Conflict,
  );
  await assert.rejects(
    manage(owner, key, { ...data, destination: "Rekening lain" }),
    Conflict,
  );
  assert.deepEqual(await manage(owner, key, data), paid);
  assert.equal((await summary(3)).wallet.paidOut, "10000");
});

test("worker expires stale sessions and challenges without affecting active sessions", async () => {
  const actor = randomUUID();
  await pool.query("INSERT INTO users(id) VALUES($1)", [actor]);
  await pool.query(
    "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES('old',$1,now()-interval '1 hour'),('fresh',$1,now()+interval '1 day')",
    [actor],
  );
  await pool.query(
    "INSERT INTO challenges VALUES('old','login','example',now()+interval '1 minute'),('fresh','login','example',now()-interval '1 minute')",
  );
  await runWorkerCycle();
  assert.deepEqual(
    (
      await pool.query("SELECT token_hash FROM sessions WHERE user_id=$1", [
        actor,
      ])
    ).rows,
    [{ token_hash: "fresh" }],
  );
  assert.equal(
    (
      await pool.query(
        "SELECT 1 FROM challenges WHERE token_hash IN ('fresh','old')",
      )
    ).rowCount,
    0,
  );
});

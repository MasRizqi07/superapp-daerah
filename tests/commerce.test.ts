import {
  cashierSummary,
  ledgerCsv,
  manage,
  summary,
} from "../packages/modules/merchant";
import { buyerOrders, historyQuery } from "../packages/modules/order-history";
import {
  factorAction,
  verifyFactor,
  totp,
  recoveryUser,
} from "../packages/modules/factors";
import { cookieName, digest } from "../packages/modules/merchant";
import { catalogQuery, searchCatalog } from "../packages/modules/catalog";
import { regionalAction, regionalOverview } from "../packages/modules/regional";
import { operatorOverview } from "../packages/modules/review";
import { auditQuery, listAuditLogs } from "../packages/modules/audit";
import {
  processDokuWebhook,
  ProviderNotConfigured,
  signDokuRequest,
  verifyDokuSignature,
  WebhookUnauthorized,
} from "../packages/modules/providers";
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
test("TOTP vector, verified enrollment, one-use codes and competing login", async () => {
  assert.equal(totp(Buffer.from("12345678901234567890"), 1), "287082");
  const actor = randomUUID(),
    token = digest(randomUUID()),
    cookie = cookieName + "=" + token;
  await pool.query("INSERT INTO users(id) VALUES($1)", [actor]);
  await pool.query("INSERT INTO passkeys VALUES($1,$2,$3,0)", [
    randomUUID(),
    actor,
    Buffer.from([3]),
  ]);
  await pool.query(
    "INSERT INTO sessions VALUES($1,$2,now()+interval '1 day',true)",
    [digest(token), actor],
  );
  await assert.rejects(factorAction("", { action: "start" }), Conflict);
  const setup = await factorAction(cookie, { action: "start" });
  if (!setup.setupKey) throw Error("Missing setup key");
  const bits = Array.from(setup.setupKey, (c) =>
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"),
  ).join("");
  const secret = Buffer.from(
    (bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)),
  );
  const n = Math.floor(Date.now() / 30000);
  const first = totp(secret, n - 1);
  const result = await factorAction(cookie, {
    action: "activate",
    code: first,
  });
  assert.equal(await recoveryUser(result.recoveryCode), actor);
  await assert.rejects(factorAction(cookie, { action: "start" }), Conflict);
  const verify = (value: unknown) =>
    transaction((db) => verifyFactor(db, actor, value));
  await assert.rejects(verify(first), Conflict);
  const outcomes = await Promise.allSettled([
    verify(totp(secret, n)),
    verify(totp(secret, n)),
  ]);
  assert.equal(outcomes.filter((x) => x.status === "fulfilled").length, 1);
  await verify(result.recoveryCode);
  await assert.rejects(recoveryUser(result.recoveryCode), Conflict);
});

test("catalog keyset ties, district totals and regional request ownership", async () => {
  const owner = randomUUID(),
    buyer = randomUUID(),
    other = randomUUID();
  await pool.query("INSERT INTO users(id) VALUES($1),($2),($3)", [
    owner,
    buyer,
    other,
  ]);
  const store = (
    await manage(owner, randomUUID(), {
      type: "store",
      name: "Kios uji",
      district: "Kecamatan uji",
    })
  ).id;
  const ids: number[] = [];
  for (const name of ["Panen A", "Panen B", "Panen C"]) {
    ids.push(
      (
        await manage(owner, randomUUID(), {
          type: "product",
          name,
          category: "Hasil bumi",
          unit: "kg",
          price: 12000,
          bulk: 10000,
          min: 3,
          stock: 10,
          preorderDays: 4,
        })
      ).id,
    );
  }
  for (const sort of ["asc", "desc", "default"]) {
    const filter = {
      q: "panen",
      timing: "preorder",
      stock: "1",
      sort,
      limit: 2,
    };
    const one = await searchCatalog(catalogQuery.parse(filter));
    const two = await searchCatalog(
      catalogQuery.parse({ ...filter, after: one.next }),
    );
    assert.deepEqual(
      [...one.items, ...two.items].map((x) => x.id),
      ids,
    );
    assert.equal(two.next, null);
  }
  assert.equal(catalogQuery.safeParse({ limit: 51 }).success, false);
  for (const id of ids.slice(0, 2))
    await submit(
      randomUUID(),
      { channel: "POS", cash: 12000, expected: 12000, items: [{ id, qty: 1 }] },
      owner,
    );
  const district = (await operatorOverview()).districts.find(
    (d) => d.district === "Kecamatan uji",
  );
  assert.equal(district.gmv_total, "24000");
  assert.equal(district.active_products, 3);
  const data = {
    action: "create",
    service: "JASTIP",
    store,
    details: "Titip belanja contoh",
  };
  const id = randomUUID();
  await assert.rejects(regionalAction(buyer, id, data), Conflict);
  await pool.query(
    "INSERT INTO store_reviews(store_id,actor,state,note) VALUES($1,$2,'APPROVED','Uji internal')",
    [store, other],
  );
  await assert.rejects(regionalAction(owner, id, data), Conflict);
  await Promise.all([
    regionalAction(buyer, id, data),
    regionalAction(buyer, id, data),
  ]);
  assert.equal((await regionalOverview(buyer)).requests.length, 1);
  assert.equal((await regionalOverview(other)).requests.length, 0);
  const update = (actor: string, state: string) =>
    regionalAction(actor, randomUUID(), { action: "update", id, state });
  await assert.rejects(update(other, "ACCEPTED"), Conflict);
  await assert.rejects(update(buyer, "ACCEPTED"), Conflict);
  await update(owner, "ACCEPTED");
  await assert.rejects(update(owner, "DONE"), Conflict);
  await update(buyer, "DONE");
  assert.equal((await regionalOverview(owner)).requests[0].state, "DONE");
});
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

  const staleOrder = randomUUID();
  await assert.rejects(
    submit(
      staleOrder,
      {
        channel: "ONLINE",
        items: [{ id: prod, qty: 1, expectedPreorderDays: 0 }],
        expected: 30000,
      },
      buyer,
    ),
    /Durasi pre-order berubah/,
  );
  assert.equal(
    (await pool.query("SELECT id FROM orders WHERE id=$1", [staleOrder]))
      .rowCount,
    0,
  );

  const courierOrder = randomUUID();
  const courierInput = {
    channel: "ONLINE" as const,
    items: [{ id: prod, qty: 1, expectedPreorderDays: 1 }],
    expected: 44000,
    fulfillment: "COURIER" as const,
    deliveryDistrict: "Licin",
    deliveryAddress: "Dusun Krajan RT 02 RW 01",
    paymentMethod: "VA" as const,
    note: "Titip di teras",
  };
  await submit(courierOrder, courierInput, buyer);
  await pool.query("UPDATE products SET preorder_days=3 WHERE id=$1", [prod]);
  await submit(courierOrder, courierInput, buyer);
  const [saved] = await buyerOrders(buyer, historyQuery.parse({}));
  assert.equal(saved.items[0].preorder_days, 1);
  assert.match(saved.detail, /pre-order 1 hari/);
  assert.match(
    (await summary(store)).incomingOrders[0].detail,
    /pre-order 1 hari/,
  );
  await assert.rejects(transition(courierOrder, "decline", owner), Conflict);
  await transition(courierOrder, "decline", buyer);
  await transition(courierOrder, "decline", buyer);
  await transition(courierOrder, "pay", buyer);
  await assert.rejects(
    transition(courierOrder, "ship", buyer, { carrier: "LOCAL" }),
    Conflict,
  );
  await transition(courierOrder, "ship", owner, { carrier: "CARGO" });
  await transition(courierOrder, "ship", owner, { carrier: "CARGO" });
  await assert.rejects(
    transition(courierOrder, "ship", owner, { carrier: "NATIONAL" }),
    Conflict,
  );
  const [shipped] = await buyerOrders(buyer, historyQuery.parse({}));
  assert.equal(shipped.shipment.carrier, "CARGO");
  assert.deepEqual(shipped.payments, ["DECLINED", "PAID"]);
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
  assert.equal((await summary(store)).wallet.reconciliation.mismatches, 0);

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

test("stock adjustment replays must match original product, delta and reason", async () => {
  const owner = randomUUID();
  const key = randomUUID();
  await pool.query("INSERT INTO users(id) VALUES($1)", [owner]);
  const store = (
    await manage(owner, randomUUID(), {
      type: "store",
      name: "Kios Stok",
      district: "Glagah",
    })
  ).id;
  const prod = (
    await manage(owner, randomUUID(), {
      type: "product",
      name: "Gula Aren",
      category: "Hasil bumi",
      unit: "500 g",
      price: 18000,
      bulk: 16000,
      min: 3,
      stock: 10,
    })
  ).id;
  const adjustData = {
    type: "adjust" as const,
    product: prod,
    delta: 5,
    reason: "Stok masuk pagi",
  };
  await manage(owner, key, adjustData);
  await manage(owner, key, adjustData);
  await assert.rejects(
    manage(owner, key, { ...adjustData, delta: 9 }),
    Conflict,
  );
  await assert.rejects(
    manage(owner, key, { ...adjustData, reason: "Alasan berbeda" }),
    Conflict,
  );
  const avail = (
    await pool.query("SELECT on_hand FROM inventory WHERE product_id=$1", [
      prod,
    ])
  ).rows[0].on_hand;
  assert.equal(avail, 15);
  assert.ok((await summary(store)).auditLogs.length >= 3);
});

test("DOKU webhook signature, fail-closed, idempotency, amount guard, and ledger balance", async () => {
  const buyer = randomUUID();
  await pool.query("INSERT INTO users(id) VALUES($1)", [buyer]);
  const order = await submit(
    randomUUID(),
    { channel: "ONLINE", items: [{ id: 1, qty: 1 }], expected: 68000 },
    buyer,
  );

  const prevId = process.env.DOKU_CLIENT_ID;
  const prevSecret = process.env.DOKU_SECRET_KEY;
  delete process.env.DOKU_CLIENT_ID;
  delete process.env.DOKU_SECRET_KEY;
  await assert.rejects(
    processDokuWebhook({
      headers: {},
      rawBody: "{}",
      requestTarget: "/api/v1/webhooks/doku",
    }),
    ProviderNotConfigured,
  );

  process.env.DOKU_CLIENT_ID = "BRN-TEST-001";
  process.env.DOKU_SECRET_KEY = "SK-test-secret-key-for-unit-tests-only";
  try {
    const target = "/api/v1/webhooks/doku";
    const ts = new Date().toISOString();
    const rawBody = JSON.stringify({
      order: { invoice_number: order.id, amount: 68000 },
      transaction: { status: "SUCCESS" },
    });
    const reqId = "doku-req-" + randomUUID().slice(0, 12);
    const signed = signDokuRequest({
      clientId: process.env.DOKU_CLIENT_ID,
      secretKey: process.env.DOKU_SECRET_KEY,
      requestId: reqId,
      requestTimestamp: ts,
      requestTarget: target,
      rawBody,
    });
    const headers = {
      "client-id": process.env.DOKU_CLIENT_ID,
      "request-id": reqId,
      "request-timestamp": ts,
      digest: signed.digest,
      signature: signed.signature,
    };

    assert.throws(
      () =>
        verifyDokuSignature({
          headers: { ...headers, signature: "HMACSHA256=invalid" },
          rawBody,
          requestTarget: target,
          clientId: process.env.DOKU_CLIENT_ID!,
          secretKey: process.env.DOKU_SECRET_KEY!,
        }),
      WebhookUnauthorized,
    );
    assert.throws(
      () =>
        verifyDokuSignature({
          headers: {
            ...headers,
            "request-timestamp": new Date(
              Date.now() - 10 * 60 * 1000,
            ).toISOString(),
          },
          rawBody,
          requestTarget: target,
          clientId: process.env.DOKU_CLIENT_ID!,
          secretKey: process.env.DOKU_SECRET_KEY!,
        }),
      WebhookUnauthorized,
    );

    const first = await processDokuWebhook({
      headers,
      rawBody,
      requestTarget: target,
    });
    assert.equal(first.ok, true);
    assert.equal(first.idempotent, false);
    assert.equal(first.status, "PAID");

    const dup = await processDokuWebhook({
      headers,
      rawBody,
      requestTarget: target,
    });
    assert.equal(dup.idempotent, true);

    const conflictingBody = JSON.stringify({
      order: { invoice_number: order.id, amount: 68000 },
      transaction: { status: "REFUNDED" },
    });
    const conflictSig = signDokuRequest({
      clientId: process.env.DOKU_CLIENT_ID,
      secretKey: process.env.DOKU_SECRET_KEY,
      requestId: reqId,
      requestTimestamp: ts,
      requestTarget: target,
      rawBody: conflictingBody,
    });
    await assert.rejects(
      processDokuWebhook({
        headers: {
          ...headers,
          digest: conflictSig.digest,
          signature: conflictSig.signature,
        },
        rawBody: conflictingBody,
        requestTarget: target,
      }),
      Conflict,
    );

    const wrongAmountBody = JSON.stringify({
      order: { invoice_number: order.id, amount: 99999 },
      transaction: { status: "REFUNDED" },
    });
    const wrongReqId = "doku-wrong-" + randomUUID().slice(0, 10);
    const wrongSig = signDokuRequest({
      clientId: process.env.DOKU_CLIENT_ID,
      secretKey: process.env.DOKU_SECRET_KEY,
      requestId: wrongReqId,
      requestTimestamp: ts,
      requestTarget: target,
      rawBody: wrongAmountBody,
    });
    await assert.rejects(
      processDokuWebhook({
        headers: {
          "client-id": process.env.DOKU_CLIENT_ID,
          "request-id": wrongReqId,
          "request-timestamp": ts,
          digest: wrongSig.digest,
          signature: wrongSig.signature,
        },
        rawBody: wrongAmountBody,
        requestTarget: target,
      }),
      Conflict,
    );

    const refundReqId = "doku-ref-" + randomUUID().slice(0, 12);
    const refundSig = signDokuRequest({
      clientId: process.env.DOKU_CLIENT_ID,
      secretKey: process.env.DOKU_SECRET_KEY,
      requestId: refundReqId,
      requestTimestamp: ts,
      requestTarget: target,
      rawBody: conflictingBody,
    });
    const refunded = await processDokuWebhook({
      headers: {
        "client-id": process.env.DOKU_CLIENT_ID,
        "request-id": refundReqId,
        "request-timestamp": ts,
        digest: refundSig.digest,
        signature: refundSig.signature,
      },
      rawBody: conflictingBody,
      requestTarget: target,
    });
    assert.equal(refunded.status, "REFUNDED");

    const ledger = (
      await pool.query(
        "SELECT sum(l.amount)::int total, count(*)::int lines FROM ledger_lines l JOIN journal_entries j ON l.journal_id=j.id WHERE j.order_id=$1",
        [order.id],
      )
    ).rows[0];
    assert.deepEqual(ledger, { total: 0, lines: 4 });

    const mismatch = (
      await pool.query(
        "SELECT mismatch FROM pilot_reconciliation WHERE id=$1",
        [order.id],
      )
    ).rows[0].mismatch;
    assert.equal(mismatch, false);
  } finally {
    if (prevId === undefined) delete process.env.DOKU_CLIENT_ID;
    else process.env.DOKU_CLIENT_ID = prevId;
    if (prevSecret === undefined) delete process.env.DOKU_SECRET_KEY;
    else process.env.DOKU_SECRET_KEY = prevSecret;
  }
});

test("audit logs enforce store owner and operator boundaries with pagination", async () => {
  const ownerA = randomUUID();
  const ownerB = randomUUID();
  const guestUser = randomUUID();
  const opUser = randomUUID();
  await pool.query("INSERT INTO users(id) VALUES($1),($2),($3),($4)", [
    ownerA,
    ownerB,
    guestUser,
    opUser,
  ]);
  const storeA = (
    await manage(ownerA, randomUUID(), {
      type: "store",
      name: "Toko Audit A",
      district: "Rogojampi",
    })
  ).id;
  const storeB = (
    await manage(ownerB, randomUUID(), {
      type: "store",
      name: "Toko Audit B",
      district: "Genteng",
    })
  ).id;
  const prodA = (
    await manage(ownerA, randomUUID(), {
      type: "product",
      name: "Teh Melati",
      category: "Minuman",
      unit: "kotak",
      price: 15000,
      bulk: 13000,
      min: 3,
      stock: 5,
    })
  ).id;
  await manage(ownerA, randomUUID(), {
    type: "adjust",
    product: prodA,
    delta: 2,
    reason: "Tambah stok audit",
  });

  await assert.rejects(
    listAuditLogs({ user_id: guestUser }, auditQuery.parse({})),
    Conflict,
  );
  await assert.rejects(
    listAuditLogs(
      { user_id: ownerA, role: "OWNER", store_id: storeA },
      auditQuery.parse({ scope: "all" }),
    ),
    Conflict,
  );

  const page1 = await listAuditLogs(
    { user_id: ownerA, role: "OWNER", store_id: storeA },
    auditQuery.parse({ limit: 2 }),
  );
  assert.equal(page1.items.length, 2);
  assert.ok(page1.items.every((e) => e.store_id === storeA));
  assert.ok(page1.next !== null);

  const page2 = await listAuditLogs(
    { user_id: ownerA, role: "OWNER", store_id: storeA },
    auditQuery.parse({ limit: 2, before: page1.next! }),
  );
  assert.ok(page2.items.length >= 1);
  assert.ok(page2.items.every((e) => e.store_id === storeA));

  const invOnly = await listAuditLogs(
    { user_id: ownerA, role: "OWNER", store_id: storeA },
    auditQuery.parse({ prefix: "inventory." }),
  );
  assert.equal(invOnly.items.length, 1);
  assert.equal(invOnly.items[0].action, "inventory.adjust");

  const globalAudit = await listAuditLogs(
    { user_id: opUser, operator: true },
    auditQuery.parse({ scope: "all", limit: 50 }),
  );
  assert.ok(globalAudit.items.some((e) => e.store_id === storeA));
  assert.ok(globalAudit.items.some((e) => e.store_id === storeB));
});

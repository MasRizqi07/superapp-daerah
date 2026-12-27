import { randomInt } from "node:crypto";
import { Pool, PoolClient } from "pg";
import { z } from "zod";
import { assertDatabasePolicy } from "./config";
import { shippingFee } from "./delivery";

assertDatabasePolicy(process.env.DATABASE_URL);

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 12,
});
pool.on("error", () => {
  console.error("Koneksi pool database terputus");
});

export class Conflict extends Error {}

export { BANYUWANGI_DISTRICTS, shippingFee } from "./delivery";

const item = z.object({
  id: z.int().positive().max(2147483647),
  qty: z.int().min(1).max(999),
  expectedPreorderDays: z.int().min(0).max(30).optional(),
});

export const checkout = z.object({
  channel: z.enum(["ONLINE", "POS"]),
  items: z.array(item).min(1).max(50),
  expected: z.int().positive(),
  cash: z.int().nonnegative().optional(),
  fulfillment: z.enum(["PICKUP", "COURIER"]).optional(),
  deliveryDistrict: z.string().trim().min(2).max(80).optional(),
  deliveryAddress: z.string().trim().min(5).max(200).optional(),
  note: z.string().trim().max(200).optional(),
  paymentMethod: z.enum(["CASH", "QRIS", "VA"]).optional(),
});

export const actions = z.enum([
  "decline",
  "ship",
  "pay",
  "cancel",
  "pickup",
  "dispute",
  "refund",
  "release",
]);

export const actionMeta = z
  .object({
    carrier: z.enum(["LOCAL", "NATIONAL", "CARGO"]).optional(),
    pin: z
      .string()
      .trim()
      .regex(/^[0-9]{6}$/)
      .optional(),
    reason: z.string().trim().min(3).max(240).optional(),
    note: z.string().trim().min(3).max(240).optional(),
  })
  .optional();

export async function transaction<T>(run: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const value = await run(db);
    await db.query("COMMIT");
    return value;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

export async function recordAudit(
  db: PoolClient,
  actorId: string | null,
  storeId: number | null,
  action: string,
  target: string,
  detail?: string,
) {
  await db.query(
    "INSERT INTO audit_logs(actor_id,store_id,action,target,detail) VALUES($1,$2,$3,$4,$5)",
    [actorId, storeId, action, target, detail ?? null],
  );
}

async function post(
  db: PoolClient,
  id: string,
  event: string,
  amount: number,
  debit: string,
  credit: string,
) {
  const j = await db.query(
    "INSERT INTO journal_entries(order_id,event) VALUES($1,$2) RETURNING id",
    [id, event],
  );
  await db.query("INSERT INTO ledger_lines VALUES($1,$2,$3),($1,$4,$5)", [
    j.rows[0].id,
    debit,
    amount,
    credit,
    -amount,
  ]);
}

async function move(
  db: PoolClient,
  id: string,
  p: number,
  event: string,
  physical: number,
  reserved: number,
  allocated: number,
) {
  const result = await db.query(
    "UPDATE inventory SET on_hand=on_hand+$2,reserved=reserved+$3,allocated=allocated+$4 WHERE product_id=$1 AND on_hand+$2>=reserved+$3+allocated+$4",
    [p, physical, reserved, allocated],
  );
  if (!result.rowCount)
    throw new Conflict("Stok berubah. Periksa jumlah barang.");
  await db.query(
    "INSERT INTO movements(order_id,product_id,event,physical,reserved,allocated) VALUES($1,$2,$3,$4,$5,$6)",
    [id, p, event, physical, reserved, allocated],
  );
}

async function emit(db: PoolClient, id: string, event: string) {
  await db.query("INSERT INTO outbox(order_id,event) VALUES($1,$2)", [
    id,
    event,
  ]);
}

export function createOrder(
  id: string,
  rawInput: z.input<typeof checkout>,
  user: string,
) {
  const input = checkout.parse(rawInput);
  return transaction(async (db) => {
    const pos = input.channel === "POS";
    const fulfillment = input.fulfillment ?? "PICKUP";
    const paymentMethod = input.paymentMethod ?? (pos ? "CASH" : "QRIS");
    if (pos && fulfillment !== "PICKUP")
      throw new Conflict("Kasir toko hanya melayani penyerahan langsung");
    if (pos && paymentMethod !== "CASH")
      throw new Conflict("Kasir pilot hanya menerima pembayaran tunai");
    if (!pos && paymentMethod === "CASH")
      throw new Conflict("Pesanan online memakai QRIS atau Virtual Account");
    if (
      fulfillment === "COURIER" &&
      (!input.deliveryDistrict || !input.deliveryAddress)
    )
      throw new Conflict("Lengkapi kecamatan dan alamat pengantaran kurir");

    const items = input.items.slice().sort((a, b) => a.id - b.id);
    const fingerprint = JSON.stringify({
      channel: input.channel,
      items,
      expected: input.expected,
      cash: input.cash,
      fulfillment,
      deliveryDistrict: input.deliveryDistrict ?? null,
      deliveryAddress: input.deliveryAddress ?? null,
      note: input.note ?? null,
      paymentMethod,
      user,
    });
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      id,
    ]);
    const old = (
      await db.query("SELECT fingerprint,status FROM orders WHERE id=$1", [id])
    ).rows[0];
    if (old) {
      if (old.fingerprint !== fingerprint)
        throw new Conflict("Kunci transaksi sudah dipakai");
      return { id, status: old.status };
    }
    const products = (
      await db.query(
        "SELECT * FROM products WHERE id=ANY($1) ORDER BY id FOR SHARE",
        [items.map((i) => i.id)],
      )
    ).rows;
    if (
      products.length !== items.length ||
      new Set(products.map((p) => p.store_id)).size !== 1
    )
      throw new Conflict("Pilih SKU yang berbeda dari satu toko");
    if (products.some((p) => p.active === false))
      throw new Conflict("Salah satu produk sedang tidak aktif");
    if (
      !pos &&
      items.some(
        (item, n) =>
          item.expectedPreorderDays !== undefined &&
          item.expectedPreorderDays !== products[n].preorder_days,
      )
    )
      throw new Conflict("Durasi pre-order berubah. Periksa lagi keranjang.");

    const store = products[0].store_id;
    const storeRow = (
      await db.query(
        "SELECT id,district FROM stores WHERE id=$1 AND (license_deadline IS NULL OR license_deadline>now()) FOR SHARE",
        [store],
      )
    ).rows[0];
    if (!storeRow) throw new Conflict("Perizinan toko perlu diperbarui");

    if (
      pos &&
      !(
        await db.query(
          "SELECT 1 FROM memberships WHERE store_id=$1 AND user_id=$2 FOR SHARE",
          [store, user],
        )
      ).rowCount
    )
      throw new Conflict("Akses kasir ditolak");

    const prices = items.map((i, n) =>
      Number(
        products[n].bulk_min && i.qty >= products[n].bulk_min
          ? products[n].bulk_price
          : products[n].price,
      ),
    );
    const subtotal = items.reduce((sum, i, n) => sum + i.qty * prices[n], 0);
    const fee = pos
      ? 0
      : shippingFee(storeRow.district, fulfillment, input.deliveryDistrict);
    const total = subtotal + fee;

    if (input.expected !== total)
      throw new Conflict("Harga berubah. Periksa kembali total.");
    if (pos && (input.cash ?? 0) < total)
      throw new Conflict("Uang tunai belum cukup");

    const status = pos ? "CASH" : "PENDING";
    const pickupCode = pos ? null : String(randomInt(100000, 1000000));

    await db.query(
      `INSERT INTO orders(
        id,store_id,channel,fingerprint,total,status,user_id,expires_at,
        fulfillment,shipping_fee,delivery_district,delivery_address,customer_note,payment_method,pickup_code,created_at
      ) VALUES(
        $1,$2,$3,$4,$5,$6,$7,CASE WHEN $6='PENDING' THEN clock_timestamp()+interval '15 minutes' END,
        $8,$9,$10,$11,$12,$13,$14,clock_timestamp()
      )`,
      [
        id,
        store,
        input.channel,
        fingerprint,
        total,
        status,
        user,
        fulfillment,
        fee,
        fulfillment === "COURIER" ? input.deliveryDistrict! : null,
        fulfillment === "COURIER" ? input.deliveryAddress! : null,
        input.note?.trim() || null,
        paymentMethod,
        pickupCode,
      ],
    );
    for (const [n, i] of items.entries()) {
      await db.query(
        `INSERT INTO order_items(order_id,product_id,name,quantity,unit_price,preorder_days)
         VALUES($1,$2,$3,$4,$5,$6)`,
        [
          id,
          i.id,
          products[n].name,
          i.qty,
          prices[n],
          pos ? 0 : products[n].preorder_days,
        ],
      );
      await move(db, id, i.id, status, pos ? -i.qty : 0, pos ? 0 : i.qty, 0);
    }
    if (pos)
      await db.query("INSERT INTO pos_tenders VALUES($1,$2,$3)", [
        id,
        input.cash,
        input.cash! - total,
      ]);
    if (pos) await post(db, id, status, total, "CASH", "SALES");
    await emit(db, id, status);
    return { id, status };
  });
}

const transitions: Record<string, [string[], string]> = {
  pay: [["PENDING"], "PAID"],
  cancel: [["PENDING"], "CANCELLED"],
  expire: [["PENDING"], "EXPIRED"],
  pickup: [["PAID"], "DELIVERED"],
  dispute: [["DELIVERED"], "DISPUTED"],
  refund: [["PAID", "DISPUTED"], "REFUNDED"],
  release: [["DELIVERED", "DISPUTED"], "SETTLED"],
};

export function change(
  id: string,
  action: z.infer<typeof actions> | "expire",
  user: string,
  rawMeta?: z.input<typeof actionMeta>,
) {
  return transaction((db) => changeInTx(db, id, action, user, rawMeta));
}

export async function changeInTx(
  db: PoolClient,
  id: string,
  action: z.infer<typeof actions> | "expire",
  user: string,
  rawMeta?: z.input<typeof actionMeta>,
) {
  const meta = actionMeta.parse(rawMeta);
  const order = (
    await db.query(
      `WITH locked AS MATERIALIZED (SELECT * FROM orders WHERE id=$1 FOR UPDATE)
       SELECT *,
        expires_at<=clock_timestamp() AS expired,
        delivered_at IS NOT NULL AND delivered_at<=clock_timestamp()-interval '24 hours' AS settle_ready
       FROM locked`,
      [id],
    )
  ).rows[0];
  if (!order) throw new Conflict("Pesanan tidak ditemukan");

  const isProvider = user === "provider:doku";
  const isSystem = user === "scheduler" || isProvider;
  const isBuyer = !isSystem && order.user_id === user;
  const memberRole: "OWNER" | "CASHIER" | undefined = isSystem
    ? undefined
    : (
        await db.query(
          "SELECT role FROM memberships WHERE store_id=$1 AND user_id=$2 FOR SHARE",
          [order.store_id, user],
        )
      ).rows[0]?.role;
  const isOperator =
    !isSystem &&
    Boolean(
      (
        await db.query("SELECT 1 FROM operators WHERE user_id=$1 FOR SHARE", [
          user,
        ])
      ).rowCount,
    );

  if (action === "ship") {
    if (
      !memberRole ||
      order.fulfillment !== "COURIER" ||
      order.status !== "PAID" ||
      !meta?.carrier
    )
      throw new Conflict("Pengiriman tidak tersedia untuk pesanan ini.");
    const result = await db.query(
      "INSERT INTO pilot_dispatch(order_id,carrier) VALUES($1,$2) ON CONFLICT DO NOTHING",
      [id, meta.carrier],
    );
    if (!result.rowCount) {
      if (
        !(
          await db.query(
            "SELECT 1 FROM pilot_dispatch WHERE order_id=$1 AND carrier=$2",
            [id, meta.carrier],
          )
        ).rowCount
      )
        throw new Conflict("Pesanan sudah memakai kurir lain.");
    } else {
      await recordAudit(
        db,
        user,
        order.store_id,
        "order.ship",
        id,
        meta.carrier,
      );
      await emit(db, id, "SHIPPED");
    }
    return { id, status: order.status };
  }
  if (action === "decline") {
    if (
      (!isBuyer && !isProvider) ||
      order.status !== "PENDING" ||
      order.expired
    )
      throw new Conflict("Pembayaran tidak tersedia.");
    const result = await db.query(
      "INSERT INTO pilot_payments(order_id,event,amount) VALUES($1,'DECLINED',$2) ON CONFLICT DO NOTHING",
      [id, order.total],
    );
    if (result.rowCount) await emit(db, id, "DECLINED");
    return { id, status: order.status };
  }
  if (action === "expire") {
    if (user !== "scheduler") throw new Conflict("Pesanan tidak ditemukan");
  } else if (action === "pay") {
    if (!isBuyer && !isProvider) throw new Conflict("Pesanan tidak ditemukan");
  } else if (action === "cancel" || action === "dispute") {
    if (!isBuyer) throw new Conflict("Pesanan tidak ditemukan");
  } else if (action === "pickup") {
    if (isBuyer) {
      if (meta?.pin && order.pickup_code && meta.pin !== order.pickup_code)
        throw new Conflict("Kode PIN serah terima tidak sesuai");
    } else if (memberRole === "OWNER" || memberRole === "CASHIER") {
      if (!meta?.pin || meta.pin !== order.pickup_code)
        throw new Conflict("Masukkan 6 digit PIN serah terima dari pembeli");
    } else {
      throw new Conflict("Pesanan tidak ditemukan");
    }
  } else if (action === "refund") {
    const operatorAllowed =
      isOperator && order.status === "DISPUTED" && !isBuyer && !memberRole;
    if (!isBuyer && memberRole !== "OWNER" && !operatorAllowed && !isProvider)
      throw new Conflict("Pesanan tidak ditemukan");
  } else if (action === "release") {
    if (order.status === "DISPUTED") {
      if (!isOperator || isBuyer || memberRole)
        throw new Conflict(
          "Sengketa hanya dapat diputuskan ke penjual oleh operator independen",
        );
    } else {
      if (!isSystem && !isBuyer && memberRole !== "OWNER" && !isOperator)
        throw new Conflict("Pesanan tidak ditemukan");
    }
  }

  const [allowed, next] = transitions[action];
  if (
    (
      await db.query("SELECT 1 FROM outbox WHERE order_id=$1 AND event=$2", [
        id,
        next,
      ])
    ).rowCount
  )
    return { id, status: order.status };

  if (
    !allowed.includes(order.status) ||
    (action === "expire" && !order.expired) ||
    (action === "pay" && order.expired)
  )
    throw new Conflict("Status berubah atau batas pembayaran berakhir");

  if (
    action === "release" &&
    order.status === "DELIVERED" &&
    !order.settle_ready
  )
    throw new Conflict("Masa tunggu komplain 24 jam belum berakhir");

  if (action === "dispute" && order.settle_ready)
    throw new Conflict("Masa komplain 24 jam sudah berakhir");

  const rows = (
    await db.query(
      "SELECT product_id,quantity FROM order_items WHERE order_id=$1 ORDER BY product_id",
      [id],
    )
  ).rows;
  for (const { product_id: p, quantity: q } of rows) {
    if (order.status === "PENDING")
      await move(db, id, p, next, 0, -q, action === "pay" ? q : 0);
    if (action === "pickup") await move(db, id, p, next, -q, 0, -q);
    if (action === "refund" && order.status === "PAID")
      await move(db, id, p, next, 0, 0, -q);
  }
  if (action === "pay")
    await post(db, id, next, Number(order.total), "PJP_SIMULATED", "HELD");
  if (action === "refund")
    await post(db, id, next, Number(order.total), "HELD", "PJP_SIMULATED");
  if (action === "release")
    await post(db, id, next, Number(order.total), "HELD", "MERCHANT_SETTLED");

  if (action === "pay" || action === "refund" || action === "release")
    await db.query(
      "INSERT INTO pilot_payments(order_id,event,amount) VALUES($1,$2,$3)",
      [id, next, order.total],
    );

  const disputeReason =
    action === "dispute"
      ? meta?.reason || "Komplain diajukan pembeli"
      : order.dispute_reason;
  const resolutionNote =
    action === "refund" || (action === "release" && order.status === "DISPUTED")
      ? meta?.note || order.resolution_note
      : order.resolution_note;

  await db.query(
    `UPDATE orders
       SET status=$2,
           delivered_at=CASE WHEN $2='DELIVERED' THEN COALESCE(delivered_at, clock_timestamp()) ELSE delivered_at END,
           settled_at=CASE WHEN $2='SETTLED' THEN now() ELSE settled_at END,
           dispute_reason=$3,
           resolution_note=$4
     WHERE id=$1`,
    [id, next, disputeReason ?? null, resolutionNote ?? null],
  );
  await emit(db, id, next);
  if (!isSystem) {
    await recordAudit(
      db,
      user,
      order.store_id,
      "order." + action,
      id,
      resolutionNote || disputeReason || next,
    );
  }
  return { id, status: next };
}

export async function dispatch() {
  await transaction(async (db) => {
    await db.query(
      "WITH batch AS (SELECT id FROM outbox WHERE processed_at IS NULL ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED), sent AS (UPDATE outbox SET processed_at=now() FROM batch WHERE outbox.id=batch.id RETURNING outbox.*) INSERT INTO inbox SELECT sent.id,o.store_id,sent.event||' • '||left(o.id::text,8) FROM sent JOIN orders o ON sent.order_id=o.id ON CONFLICT DO NOTHING",
    );
  });
  const expired = await pool.query(
    "SELECT id FROM orders WHERE status='PENDING' AND expires_at<=now() ORDER BY expires_at LIMIT 100",
  );
  for (const row of expired.rows)
    try {
      await change(row.id, "expire", "scheduler");
    } catch (e) {
      if (!(e instanceof Conflict)) throw e;
    }

  const matured = await pool.query(
    "SELECT id FROM orders WHERE status='DELIVERED' AND delivered_at<=now()-interval '24 hours' ORDER BY delivered_at LIMIT 100",
  );
  for (const row of matured.rows)
    try {
      await change(row.id, "release", "scheduler");
    } catch (e) {
      if (!(e instanceof Conflict)) throw e;
    }
}

export async function runWorkerCycle() {
  await dispatch();
  await pool.query("DELETE FROM account_factors WHERE pending_until<=now()");
  await pool.query("DELETE FROM challenges WHERE expires_at<=now()");
  await pool.query(
    "DELETE FROM sessions WHERE token_hash IN (SELECT token_hash FROM sessions WHERE expires_at<=now() LIMIT 100)",
  );
}

import { randomBytes, createHash } from "node:crypto";
import { z } from "zod";
import { pool, transaction, Conflict, recordAudit } from "./commerce";

export const digest = (v: string) =>
  createHash("sha256").update(v).digest("hex");

export const cookieName =
  process.env.PILOT_COMPOSE === "1"
    ? "pilot_docker"
    : process.env.PILOT_PROTOTYPE === "1"
      ? "pilot_demo"
      : "pilot";

export function sessionHash(cookie = "") {
  const token = cookie
    .split(";")
    .map((x) => x.trim())
    .find((x) => x.startsWith(cookieName + "="))
    ?.slice(cookieName.length + 1);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  return token ? digest(token) : null;
}

export async function current(cookie = "") {
  const hash = sessionHash(cookie);
  if (!hash) return;
  return (
    await pool.query(
      `SELECT a.user_id,a.verified,u.display_name,
        EXISTS(SELECT 1 FROM account_factors WHERE user_id=a.user_id AND last_step IS NOT NULL) AS mfa,
        a.verified AND EXISTS(SELECT 1 FROM operators WHERE user_id=a.user_id) AS operator,
        m.role,s.id store_id,s.name,s.district,s.license_deadline,
        (SELECT json_build_object('code', left(r.id::text,8),'store',t.name,'expires',r.expires_at)
         FROM cashier_requests r JOIN stores t ON t.id=r.store_id
         WHERE r.user_id=a.user_id AND r.closed_at IS NULL AND r.approved_at IS NULL AND r.expires_at>now()) pending
       FROM sessions a
       JOIN users u ON a.user_id=u.id
       LEFT JOIN memberships m ON a.user_id=m.user_id
       LEFT JOIN stores s ON m.store_id=s.id
       WHERE token_hash=$1 AND expires_at>now()`,
      [hash],
    )
  ).rows[0];
}

export async function guest() {
  return transaction(async (db) => {
    const token = randomBytes(32).toString("hex");
    const id = (await db.query("INSERT INTO users DEFAULT VALUES RETURNING id"))
      .rows[0].id;
    await db.query(
      "INSERT INTO sessions VALUES($1,$2,now()+interval '7 days')",
      [digest(token), id],
    );
    return token;
  });
}

const text = z.string().trim().min(2).max(80);
const money = z.int().min(1).max(100000000);
const categoryEnum = z.enum(["Camilan", "Hasil bumi", "Minuman"]);

const schema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("apply"),
    store: z.int().positive().max(2147483647),
    name: text,
  }),
  z.object({ type: z.enum(["approve", "deny", "revoke"]), request: z.uuid() }),
  z.object({ type: z.literal("store"), name: text, district: text }),
  z.object({
    type: z.literal("product"),
    name: text,
    unit: text,
    category: categoryEnum,
    price: money,
    bulk: money,
    min: z.int().min(2).max(999),
    stock: z.int().min(0).max(100000),
    preorderDays: z.int().min(0).max(30).optional(),
  }),
  z.object({
    type: z.literal("update_product"),
    product: z.int().positive(),
    name: text,
    unit: text,
    category: categoryEnum,
    price: money,
    bulk: money,
    min: z.int().min(2).max(999),
    preorderDays: z.int().min(0).max(30).optional(),
    active: z.boolean(),
  }),
  z.object({
    type: z.literal("adjust"),
    product: z.int().positive(),
    delta: z
      .int()
      .min(-100000)
      .max(100000)
      .refine((x) => x !== 0),
    reason: text,
  }),
  z.object({
    type: z.literal("shift_open"),
    openingCash: z.int().min(0).max(1000000000),
    note: z.string().trim().max(160).optional(),
  }),
  z.object({
    type: z.literal("shift_close"),
    shiftId: z.uuid().optional(),
    closingCash: z.int().min(0).max(1000000000),
    note: z.string().trim().max(160).optional(),
  }),
  z.object({
    type: z.literal("payout"),
    amount: z.int().min(10000).max(1000000000),
    destination: z.string().trim().min(4).max(120),
  }),
]);

export async function manage(user: string, key: string, body: unknown) {
  const data = schema.parse(body);
  return transaction(async (db) => {
    await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [user]);
    const member = (
      await db.query("SELECT * FROM memberships WHERE user_id=$1", [user])
    ).rows[0];

    if (data.type === "apply" || data.type === "store") {
      if (member) throw new Conflict("Sesi sudah terhubung ke toko");
      if (
        data.type === "apply" &&
        (
          await db.query(
            "SELECT 1 FROM cashier_requests WHERE id=$1 AND user_id=$2",
            [key, user],
          )
        ).rowCount
      )
        return { id: key };
      await db.query(
        "UPDATE cashier_requests SET closed_at=now(),closed_by=$1 WHERE user_id=$1 AND closed_at IS NULL",
        [user],
      );
      if (data.type === "apply") {
        const result = await db.query(
          "INSERT INTO cashier_requests(id,user_id,store_id,name) SELECT $1,$2,store_id,$4 FROM memberships WHERE store_id=$3 AND role='OWNER' LIMIT 1",
          [key, user, data.store, data.name],
        );
        if (!result.rowCount) throw new Conflict("Nomor toko tidak ditemukan");
        return { id: key };
      }

      const store = (
        await db.query(
          "INSERT INTO stores(name,district,license_deadline) VALUES($1,$2,now()+interval '6 months') RETURNING id",
          [data.name, data.district],
        )
      ).rows[0];
      await db.query("INSERT INTO memberships VALUES($1,$2,'OWNER')", [
        user,
        store.id,
      ]);
      await recordAudit(
        db,
        user,
        store.id,
        "store.create",
        String(store.id),
        data.name + " (" + data.district + ")",
      );
      return store;
    }

    if (data.type === "shift_open" || data.type === "shift_close") {
      if (!member) throw new Conflict("Akses staf toko diperlukan");
      await db.query("SELECT id FROM stores WHERE id=$1 FOR UPDATE", [
        member.store_id,
      ]);
      if (data.type === "shift_open") {
        const sameKey = (
          await db.query(
            "SELECT id FROM pos_shifts WHERE id=$1 AND store_id=$2",
            [key, member.store_id],
          )
        ).rows[0];
        if (sameKey) return sameKey;
        const active = (
          await db.query(
            "SELECT id FROM pos_shifts WHERE store_id=$1 AND closed_at IS NULL",
            [member.store_id],
          )
        ).rows[0];
        if (active) throw new Conflict("Masih ada shift kasir yang aktif");
        await db.query(
          "INSERT INTO pos_shifts(id,store_id,opened_by,opening_cash,note,opened_at) VALUES($1,$2,$3,$4,$5,clock_timestamp())",
          [
            key,
            member.store_id,
            user,
            data.openingCash,
            data.note?.trim() || null,
          ],
        );
        await recordAudit(
          db,
          user,
          member.store_id,
          "shift.open",
          key,
          "Modal Rp" + data.openingCash,
        );
        return { id: key };
      }

      const active = (
        await db.query(
          "SELECT * FROM pos_shifts WHERE store_id=$1 AND CASE WHEN $2::uuid IS NULL THEN closed_at IS NULL ELSE id=$2 END FOR UPDATE",
          [member.store_id, data.shiftId ?? null],
        )
      ).rows[0];
      if (!active)
        throw new Conflict("Shift tidak aktif. Periksa kembali shift kasir.");
      if (active.closed_at) {
        if (
          active.closed_by !== user ||
          Number(active.closing_cash_counted) !== data.closingCash
        )
          throw new Conflict("Shift ini sudah ditutup. Periksa riwayat kasir.");
        return {
          id: active.id,
          expectedCash: Number(active.expected_cash),
          variance: Number(active.variance),
        };
      }
      const cashSales = Number(
        (
          await db.query(
            "SELECT coalesce(sum(total),0) s FROM orders WHERE store_id=$1 AND status='CASH' AND created_at>=(SELECT opened_at FROM pos_shifts WHERE id=$2)",
            [member.store_id, active.id],
          )
        ).rows[0].s,
      );
      const expectedCash = Number(active.opening_cash) + cashSales;
      const variance = data.closingCash - expectedCash;
      const mergedNote = [active.note, data.note?.trim()]
        .filter(Boolean)
        .join(" · ");
      await db.query(
        `UPDATE pos_shifts
           SET closed_by=$2,
               closing_cash_counted=$3,
               expected_cash=$4,
               variance=$5,
               note=$6,
               closed_at=clock_timestamp()
         WHERE id=$1`,
        [
          active.id,
          user,
          data.closingCash,
          expectedCash,
          variance,
          mergedNote || null,
        ],
      );
      await recordAudit(
        db,
        user,
        member.store_id,
        "shift.close",
        active.id,
        "Selisih Rp" + variance,
      );
      return { id: active.id, expectedCash, variance };
    }

    if (member?.role !== "OWNER")
      throw new Conflict("Akses pemilik toko diperlukan");

    if ("request" in data) {
      const params = [data.request, member.store_id, user];
      const approve = data.type === "approve";
      if (approve)
        await db.query(
          "SELECT id FROM users WHERE id=(SELECT user_id FROM cashier_requests WHERE id=$1 AND store_id=$2 AND closed_at IS NULL) FOR UPDATE",
          [data.request, member.store_id],
        );
      const row = (
        await db.query(
          approve
            ? "UPDATE cashier_requests SET approved_at=now(),approved_by=$3 WHERE id=$1 AND store_id=$2 AND closed_at IS NULL AND approved_at IS NULL AND expires_at>clock_timestamp() RETURNING user_id"
            : "UPDATE cashier_requests SET closed_at=now(),closed_by=$3 WHERE id=$1 AND store_id=$2 AND closed_at IS NULL AND (approved_at IS NOT NULL)=$4 RETURNING user_id",
          approve ? params : [...params, data.type === "revoke"],
        )
      ).rows[0];
      if (!row)
        throw new Conflict(
          "Permintaan sudah berubah atau kedaluwarsa. Muat ulang halaman.",
        );
      if (approve)
        await db.query("INSERT INTO memberships VALUES($1,$2,'CASHIER')", [
          row.user_id,
          member.store_id,
        ]);
      if (data.type === "revoke")
        await db.query(
          "DELETE FROM memberships WHERE user_id=$1 AND store_id=$2 AND role='CASHIER'",
          [row.user_id, member.store_id],
        );
      await recordAudit(
        db,
        user,
        member.store_id,
        "staff." + data.type,
        data.request,
      );
      return { id: data.request };
    }

    if (data.type === "product") {
      if (data.bulk > data.price)
        throw new Conflict("Harga grosir melebihi harga satuan");
      const existing = (
        await db.query(
          "SELECT product_id id FROM product_requests WHERE user_id=$1 AND id=$2",
          [user, key],
        )
      ).rows[0];
      if (existing) return existing;
      const product = (
        await db.query(
          "INSERT INTO products(store_id,name,category,unit,price,bulk_min,bulk_price,preorder_days) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
          [
            member.store_id,
            data.name,
            data.category,
            data.unit,
            data.price,
            data.min,
            data.bulk,
            data.preorderDays ?? 0,
          ],
        )
      ).rows[0];
      await db.query("INSERT INTO inventory VALUES($1,$2)", [
        product.id,
        data.stock,
      ]);
      await db.query("INSERT INTO product_requests VALUES($1,$2,$3)", [
        key,
        user,
        product.id,
      ]);
      if (data.stock)
        await db.query(
          "INSERT INTO stock_adjustments VALUES($1,$2,$3,$4,'Stok awal')",
          [key, product.id, user, data.stock],
        );
      await recordAudit(
        db,
        user,
        member.store_id,
        "product.create",
        String(product.id),
        data.name,
      );
      return product;
    }

    if (data.type === "update_product") {
      if (data.bulk > data.price)
        throw new Conflict("Harga grosir melebihi harga satuan");
      const updated = await db.query(
        `UPDATE products
            SET name=$3,
                unit=$4,
                category=$5,
                price=$6,
                bulk_min=$7,
                bulk_price=$8,
                preorder_days=$9,
                active=$10
          WHERE id=$1 AND store_id=$2
          RETURNING id`,
        [
          data.product,
          member.store_id,
          data.name,
          data.unit,
          data.category,
          data.price,
          data.min,
          data.bulk,
          data.preorderDays ?? 0,
          data.active,
        ],
      );
      if (!updated.rowCount)
        throw new Conflict("Produk tidak ditemukan di toko Anda");
      await recordAudit(
        db,
        user,
        member.store_id,
        "product.update",
        String(data.product),
        data.name + (data.active ? " (aktif)" : " (arsip)"),
      );
      return { id: data.product };
    }

    if (data.type === "payout") {
      await db.query("SELECT id FROM stores WHERE id=$1 FOR UPDATE", [
        member.store_id,
      ]);
      const existing = (
        await db.query(
          "SELECT store_id,requested_by,amount,destination FROM store_payouts WHERE id=$1",
          [key],
        )
      ).rows[0];
      if (existing) {
        if (
          existing.store_id !== member.store_id ||
          existing.requested_by !== user ||
          Number(existing.amount) !== data.amount ||
          existing.destination !== data.destination
        )
          throw new Conflict(
            "Kunci pencairan sudah dipakai untuk permintaan berbeda",
          );
        return { id: key, amount: data.amount };
      }
      if (
        (
          await db.query(
            "SELECT 1 FROM pilot_reconciliation WHERE store_id=$1 AND mismatch LIMIT 1",
            [member.store_id],
          )
        ).rowCount
      )
        throw new Conflict(
          "Jurnal belum cocok. Periksa rekonsiliasi sebelum menarik saldo.",
        );
      const settledTotal = Number(
        (
          await db.query(
            "SELECT coalesce(sum(total),0) s FROM orders WHERE store_id=$1 AND status='SETTLED'",
            [member.store_id],
          )
        ).rows[0].s,
      );
      const paidOut = Number(
        (
          await db.query(
            "SELECT coalesce(sum(amount),0) s FROM store_payouts WHERE store_id=$1",
            [member.store_id],
          )
        ).rows[0].s,
      );
      const available = settledTotal - paidOut;
      if (data.amount > available)
        throw new Conflict("Saldo siap cair tidak mencukupi");
      await db.query(
        "INSERT INTO store_payouts(id,store_id,requested_by,amount,destination) VALUES($1,$2,$3,$4,$5)",
        [key, member.store_id, user, data.amount, data.destination],
      );
      await recordAudit(
        db,
        user,
        member.store_id,
        "wallet.payout",
        key,
        "Rp" + data.amount + " -> " + data.destination,
      );
      return { id: key, amount: data.amount };
    }

    const prevAdj = (
      await db.query<{
        product_id: number;
        user_id: string;
        delta: number;
        reason: string;
      }>(
        "SELECT product_id,user_id,delta,reason FROM stock_adjustments WHERE id=$1",
        [key],
      )
    ).rows[0];
    if (prevAdj) {
      if (
        prevAdj.user_id !== user ||
        prevAdj.product_id !== data.product ||
        prevAdj.delta !== data.delta ||
        prevAdj.reason !== data.reason
      )
        throw new Conflict(
          "Kunci penyesuaian stok sudah dipakai untuk permintaan berbeda",
        );
      return { id: key };
    }
    const result = await db.query(
      "UPDATE inventory i SET on_hand=on_hand+$1 FROM products p WHERE i.product_id=p.id AND p.store_id=$2 AND p.id=$3 AND on_hand+$1>=allocated+reserved",
      [data.delta, member.store_id, data.product],
    );
    if (!result.rowCount)
      throw new Conflict("Stok tidak cukup atau produk di luar toko");
    await db.query("INSERT INTO stock_adjustments VALUES($1,$2,$3,$4,$5)", [
      key,
      data.product,
      user,
      data.delta,
      data.reason,
    ]);
    await recordAudit(
      db,
      user,
      member.store_id,
      "inventory.adjust",
      String(data.product),
      (data.delta > 0 ? "+" : "") + data.delta + " (" + data.reason + ")",
    );
    return { id: key };
  });
}

async function registerSummary(store: number, cashier: boolean) {
  const openShiftRow = (
    await pool.query(
      `SELECT sh.id,sh.opening_cash,sh.note,sh.opened_at,
        coalesce((SELECT sum(o.total) FROM orders o WHERE o.store_id=sh.store_id AND o.status='CASH' AND o.created_at>=sh.opened_at),0) AS cash_sales
       FROM pos_shifts sh
       WHERE sh.store_id=$1 AND sh.closed_at IS NULL`,
      [store],
    )
  ).rows[0];

  const shiftHistory = (
    await pool.query(
      `SELECT id,opening_cash,closing_cash_counted,expected_cash,variance,note,opened_at,closed_at
       FROM pos_shifts
       WHERE store_id=$1 AND closed_at IS NOT NULL
       ORDER BY closed_at DESC LIMIT 5`,
      [store],
    )
  ).rows;

  const incomingOrders = (
    await pool.query(
      `SELECT o.id,o.status,o.total,o.shipping_fee,o.fulfillment,o.delivery_district,
        o.delivery_address,o.customer_note,o.payment_method,o.dispute_reason,o.resolution_note,
        o.created_at,o.delivered_at,o.settled_at,
        (o.delivered_at IS NOT NULL AND o.delivered_at<=now()-interval '24 hours') AS settle_ready,
        i.detail,d.tracking,d.carrier
       FROM orders o
       LEFT JOIN pilot_dispatch d ON d.order_id=o.id
       JOIN LATERAL (
         SELECT string_agg(name||' × '||quantity||
           CASE WHEN preorder_days>0 THEN ' (pre-order '||preorder_days||' hari)' ELSE '' END,
           ', ' ORDER BY product_id) AS detail
         FROM order_items WHERE order_id=o.id
       ) i ON true
       WHERE o.store_id=$1 AND o.channel='ONLINE' AND (NOT $2::boolean OR o.status='PAID')
       ORDER BY (o.status IN ('PAID','DISPUTED')) DESC,
         CASE WHEN o.status IN ('PAID','DISPUTED') THEN o.created_at END ASC,
         o.created_at DESC, o.id DESC
       LIMIT 25`,
      [store, cashier],
    )
  ).rows;

  return {
    shift: { active: openShiftRow ?? null, history: shiftHistory },
    incomingOrders,
  };
}

export function cashierSummary(store: number) {
  return registerSummary(store, true);
}

export async function summary(store: number) {
  const register = await registerSummary(store, false);
  const reconciliation = (
    await pool.query(
      "SELECT count(*)::int checked,count(*) FILTER(WHERE mismatch)::int mismatches FROM pilot_reconciliation WHERE store_id=$1",
      [store],
    )
  ).rows[0];
  const totals = (
    await pool.query(
      `SELECT
        coalesce(sum(total) filter(where status='CASH' AND (created_at AT TIME ZONE 'Asia/Jakarta')::date=(now() AT TIME ZONE 'Asia/Jakarta')::date),0) cash,
        coalesce(sum(total) filter(where status in ('PAID','DELIVERED','DISPUTED')),0) held,
        coalesce(sum(total) filter(where status='SETTLED'),0) settled_total
       FROM orders WHERE store_id=$1`,
      [store],
    )
  ).rows[0];

  const payouts = (
    await pool.query(
      "SELECT id,amount,destination,created_at FROM store_payouts WHERE store_id=$1 ORDER BY created_at DESC LIMIT 10",
      [store],
    )
  ).rows;

  const paidOut = Number(
    (
      await pool.query(
        "SELECT coalesce(sum(amount),0) s FROM store_payouts WHERE store_id=$1",
        [store],
      )
    ).rows[0].s,
  );

  const messages = (
    await pool.query(
      "SELECT message FROM inbox WHERE store_id=$1 ORDER BY event_id DESC LIMIT 8",
      [store],
    )
  ).rows;

  const staff = (
    await pool.query(
      "SELECT id,name,approved_at IS NOT NULL active FROM cashier_requests WHERE store_id=$1 AND closed_at IS NULL AND (approved_at IS NOT NULL OR expires_at>now()) ORDER BY requested_at DESC",
      [store],
    )
  ).rows;

  const review = (
    await pool.query(
      "SELECT state,note,(SELECT review_id FROM review_files WHERE review_id=store_reviews.id) attachment FROM store_reviews WHERE store_id=$1 ORDER BY id DESC LIMIT 1",
      [store],
    )
  ).rows[0];

  const sales = (
    await pool.query(
      `SELECT to_char(d,'DD/MM') AS label,coalesce(sum(total),0) amount,count(o.id)::int receipts
       FROM generate_series((now() at time zone 'Asia/Jakarta')::date::timestamp-interval '6 days',(now() at time zone 'Asia/Jakarta')::date::timestamp,interval '1 day') AS days(d)
       LEFT JOIN orders o ON o.store_id=$1 AND o.status='CASH' AND o.created_at>=d AT TIME ZONE 'Asia/Jakarta' AND o.created_at<(d+interval '1 day') AT TIME ZONE 'Asia/Jakarta'
       GROUP BY d ORDER BY d`,
      [store],
    )
  ).rows;

  const storeProducts = (
    await pool.query(
      `SELECT p.id,p.name,p.category,p.unit,p.price,p.bulk_price,p.bulk_min,p.preorder_days,p.active,
        i.on_hand,i.reserved,i.allocated,(i.on_hand-i.reserved-i.allocated) AS available
       FROM products p
       JOIN inventory i ON i.product_id=p.id
       WHERE p.store_id=$1
       ORDER BY p.id`,
      [store],
    )
  ).rows;

  const auditLogs = (
    await pool.query(
      `SELECT id::text,action,target,detail,created_at
       FROM audit_logs
       WHERE store_id=$1
       ORDER BY id DESC
       LIMIT 10`,
      [store],
    )
  ).rows;

  return {
    review,
    sales,
    staff,
    storeProducts,
    auditLogs,
    ...register,
    wallet: {
      reconciliation,
      settledTotal: String(totals.settled_total),
      paidOut: String(paidOut),
      availablePayout: String(
        Math.max(0, Number(totals.settled_total) - paidOut),
      ),
      payouts,
    },
    cash: totals.cash,
    held: totals.held,
    messages: messages.map((x) => x.message),
  };
}

function escapeCsv(val: unknown): string {
  const raw = String(val ?? "");
  const safe = /^[=+\-@\t\r]/.test(raw) ? "'" + raw : raw;
  return /[",\n\r]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe;
}

export async function ledgerCsv(store: number): Promise<string> {
  const rows = (
    await pool.query(
      `SELECT
        to_char(j.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') AS waktu_wib,
        j.id AS jurnal_id,
        o.id AS pesanan_id,
        o.channel AS kanal,
        j.event AS kejadian,
        l.account AS akun,
        CASE WHEN l.amount > 0 THEN l.amount ELSE 0 END AS debit,
        CASE WHEN l.amount < 0 THEN -l.amount ELSE 0 END AS kredit
       FROM journal_entries j
       JOIN orders o ON o.id=j.order_id
       JOIN ledger_lines l ON l.journal_id=j.id
       WHERE o.store_id=$1
       ORDER BY j.id DESC, l.account ASC
       LIMIT 1000`,
      [store],
    )
  ).rows;
  const header =
    "Waktu WIB,Jurnal ID,Pesanan ID,Kanal,Event,Akun,Debit (Rp),Kredit (Rp)";
  const lines = rows.map((r) =>
    [
      r.waktu_wib,
      r.jurnal_id,
      r.pesanan_id,
      r.kanal,
      r.kejadian,
      r.akun,
      r.debit,
      r.kredit,
    ]
      .map(escapeCsv)
      .join(","),
  );
  return "\uFEFF" + [header, ...lines].join("\r\n");
}

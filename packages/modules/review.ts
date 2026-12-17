import { z } from "zod";
import { pool, transaction, Conflict, recordAudit } from "./commerce";
import { sessionHash } from "./merchant";
import { imageData } from "./media";

const file = z.string().min(4).max(2097152).base64();

const schema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("profile"),
    name: z.string().trim().min(2).max(60),
  }),
  z.object({
    type: z.literal("photo"),
    product: z.int().positive().max(2147483647),
    image: file,
  }),
  z.object({
    type: z.literal("submit"),
    image: file.optional(),
    note: z.string().trim().min(5).max(300),
  }),
  z.object({
    type: z.literal("review"),
    id: z.string().regex(/^\d{1,18}$/),
    state: z.enum(["APPROVED", "REVISION"]),
    note: z.string().trim().min(5).max(300),
  }),
  z.object({
    type: z.literal("renew_license"),
    store: z.int().positive().max(2147483647),
    months: z.int().min(1).max(24),
  }),
]);

export async function queue() {
  return (
    await pool.query(
      `SELECT r.id,r.store_id,r.note,EXISTS(SELECT 1 FROM review_files WHERE review_id=r.id) attached,r.created_at,s.name,s.district
       FROM store_reviews r
       JOIN stores s ON s.id=r.store_id
       WHERE r.state='PENDING' AND NOT EXISTS(SELECT 1 FROM store_reviews n WHERE n.store_id=r.store_id AND n.id>r.id)
       ORDER BY r.id LIMIT 50`,
    )
  ).rows;
}

export async function operatorOverview() {
  const [pendingQueue, disputes, districts, licensedStores] = await Promise.all(
    [
      queue(),
      pool.query(
        `SELECT o.id,o.store_id,s.name AS store,s.district,o.total,o.fulfillment,
          o.delivery_district,o.dispute_reason,o.created_at,o.delivered_at,
          string_agg(i.name||' × '||i.quantity,', ' ORDER BY i.product_id) AS detail
         FROM orders o
         JOIN stores s ON s.id=o.store_id
         JOIN order_items i ON i.order_id=o.id
         WHERE o.status='DISPUTED'
         GROUP BY o.id,s.name,s.district
         ORDER BY o.created_at ASC
         LIMIT 50`,
      ),
      pool.query(
        `SELECT
          s.district,
          count(DISTINCT s.id)::int AS stores,
          count(DISTINCT p.id) FILTER (WHERE p.active)::int AS active_products,
          count(DISTINCT o.id) FILTER (WHERE o.status IN ('CASH','PAID','DELIVERED','SETTLED'))::int AS paid_orders,
          coalesce(sum(DISTINCT CASE WHEN o.status IN ('CASH','PAID','DELIVERED','SETTLED') THEN o.total ELSE 0 END), 0) AS gmv_sample
         FROM stores s
         LEFT JOIN products p ON p.store_id=s.id
         LEFT JOIN orders o ON o.store_id=s.id
         GROUP BY s.district
         ORDER BY stores DESC, s.district ASC`,
      ),
      pool.query(
        `SELECT s.id,s.name,s.district,s.license_deadline,
          (SELECT state FROM store_reviews r WHERE r.store_id=s.id ORDER BY r.id DESC LIMIT 1) AS review_state
         FROM stores s
         WHERE s.license_deadline IS NOT NULL
         ORDER BY s.license_deadline ASC
         LIMIT 30`,
      ),
    ],
  );
  // Accurate GMV aggregation per district without row fan-out
  const gmvByDistrict = (
    await pool.query(
      `SELECT s.district,
        count(o.id)::int AS orders_count,
        coalesce(sum(o.total),0) AS gmv_total,
        count(o.id) FILTER (WHERE o.status='DISPUTED')::int AS disputed_count
       FROM stores s
       LEFT JOIN orders o ON o.store_id=s.id AND o.status IN ('CASH','PAID','DELIVERED','SETTLED','DISPUTED')
       GROUP BY s.district`,
    )
  ).rows;
  const gmvMap = new Map(gmvByDistrict.map((g) => [g.district, g]));

  return {
    queue: pendingQueue,
    disputes: disputes.rows,
    districts: districts.rows.map((d) => {
      const g = gmvMap.get(d.district);
      return {
        district: d.district,
        stores: d.stores,
        active_products: d.active_products,
        orders_count: g?.orders_count ?? 0,
        gmv_total: String(g?.gmv_total ?? 0),
        disputed_count: g?.disputed_count ?? 0,
      };
    }),
    licensedStores: licensedStores.rows,
  };
}

export async function updateProfile(cookie: string, input: unknown) {
  const data = schema.parse(input);
  const image =
    "image" in data && data.image
      ? await imageData(data.image, data.type === "photo")
      : null;
  return transaction(async (db) => {
    const actor = (
      await db.query(
        "SELECT user_id FROM sessions WHERE token_hash=$1 AND verified AND expires_at>now() FOR SHARE",
        [sessionHash(cookie)],
      )
    ).rows[0];
    if (!actor) throw new Conflict("Masuk dengan passkey terlebih dahulu");
    const user = actor.user_id;
    if (data.type === "profile") {
      await db.query("UPDATE users SET display_name=$1 WHERE id=$2", [
        data.name,
        user,
      ]);
      return { ok: true };
    }
    const store = (
      await db.query(
        "SELECT store_id FROM memberships WHERE user_id=$1 AND role='OWNER'",
        [user],
      )
    ).rows[0]?.store_id;

    if (data.type === "photo") {
      const result = await db.query(
        "INSERT INTO product_photos(product_id,image) SELECT id,$1 FROM products WHERE id=$2 AND store_id=$3 ON CONFLICT(product_id) DO UPDATE SET image=excluded.image,version=gen_random_uuid()",
        [image, data.product, store],
      );
      if (!result.rowCount)
        throw new Conflict("Produk tidak tersedia di toko ini");
      return { ok: true };
    }

    if (data.type === "renew_license") {
      if (
        !(
          await db.query(
            "SELECT user_id FROM operators WHERE user_id=$1 FOR SHARE",
            [user],
          )
        ).rowCount
      )
        throw new Conflict("Akses peninjau diperlukan");
      if (data.store === store)
        throw new Conflict("Toko sendiri harus diperpanjang operator lain");
      const updated = await db.query(
        `UPDATE stores
            SET license_deadline = GREATEST(COALESCE(license_deadline, now()), now()) + make_interval(months => $2)
          WHERE id=$1
          RETURNING id, license_deadline`,
        [data.store, data.months],
      );
      if (!updated.rowCount) throw new Conflict("Toko tidak ditemukan");
      await recordAudit(
        db,
        user,
        data.store,
        "store.renew_license",
        String(data.store),
        "+" + data.months + " bulan",
      );
      return { ok: true };
    }

    let target = store;
    if (data.type === "review") {
      if (
        !(
          await db.query(
            "SELECT user_id FROM operators WHERE user_id=$1 FOR SHARE",
            [user],
          )
        ).rowCount
      )
        throw new Conflict("Akses peninjau diperlukan");
      target = (
        await db.query("SELECT store_id FROM store_reviews WHERE id=$1", [
          data.id,
        ])
      ).rows[0]?.store_id;
      if (target === store)
        throw new Conflict("Toko sendiri harus ditinjau operator lain");
    }
    if (!target) throw new Conflict("Toko tidak ditemukan");
    await db.query("SELECT id FROM stores WHERE id=$1 FOR UPDATE", [target]);
    const prev = (
      await db.query(
        "SELECT id,state FROM store_reviews WHERE store_id=$1 ORDER BY id DESC LIMIT 1",
        [target],
      )
    ).rows[0];
    if (
      data.type === "review"
        ? prev?.id !== data.id || prev?.state !== "PENDING"
        : prev && prev.state !== "REVISION"
    )
      throw new Conflict("Status sudah berubah, muat ulang halaman");
    const inserted = await db.query(
      "INSERT INTO store_reviews(store_id,actor,state,note) VALUES($1,$2,$3,$4) RETURNING id",
      [
        target,
        user,
        data.type === "submit" ? "PENDING" : data.state,
        data.note,
      ],
    );
    if (image)
      await db.query("INSERT INTO review_files VALUES($1,$2)", [
        inserted.rows[0].id,
        image,
      ]);
    await recordAudit(
      db,
      user,
      target,
      data.type === "submit" ? "review.submit" : "review.decide",
      String(inserted.rows[0].id),
      data.type === "submit" ? "PENDING" : data.state,
    );
    return { ok: true };
  });
}

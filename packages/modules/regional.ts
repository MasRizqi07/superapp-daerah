import { z } from "zod";
import { Conflict, pool, recordAudit, transaction } from "./commerce";

const service = z.enum([
  "BUMDES",
  "PJP",
  "JASTIP",
  "COURIER",
  "CARGO",
  "HARVEST",
]);
const command = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("create"),
    store: z.int().positive().max(2147483647),
    service,
    details: z.string().trim().min(5).max(240),
  }),
  z.strictObject({
    action: z.literal("update"),
    id: z.uuid(),
    state: z.enum(["ACCEPTED", "CANCELLED", "DECLINED", "DONE"]),
  }),
]);
const eligible = `s.license_deadline>now() OR s.license_deadline IS NULL`;

export async function regionalOverview(user: string) {
  const stores = await pool.query(
    `SELECT s.id,s.name,s.district FROM stores s
    WHERE (${eligible}) AND EXISTS(SELECT 1 FROM memberships WHERE store_id=s.id AND role='OWNER')
    AND NOT EXISTS(SELECT 1 FROM memberships WHERE store_id=s.id AND user_id=$1)
    AND (SELECT state FROM store_reviews WHERE store_id=s.id ORDER BY id DESC LIMIT 1)='APPROVED'
    ORDER BY s.name,s.id`,
    [user],
  );
  const requests = await pool.query(
    `SELECT r.id,r.service,r.details,r.state,r.requester=$1 AS mine,s.name
    FROM regional_requests r JOIN stores s ON s.id=r.store_id WHERE r.requester=$1 OR EXISTS(
      SELECT 1 FROM memberships m WHERE m.user_id=$1 AND m.store_id=s.id AND m.role='OWNER')
    ORDER BY r.state IN ('OPEN','ACCEPTED') DESC,r.updated_at DESC,r.id DESC LIMIT 100`,
    [user],
  );
  return { stores: stores.rows, requests: requests.rows };
}

export async function regionalAction(user: string, key: string, raw: unknown) {
  const data = command.parse(raw);
  return transaction(async (db) => {
    const missing = new Conflict(
      "Permintaan tidak tersedia atau status sudah berubah.",
    );
    if (data.action === "create") {
      const allowed = await db.query(
        `SELECT s.id FROM stores s WHERE s.id=$1 AND (${eligible})
        AND EXISTS(SELECT 1 FROM memberships WHERE store_id=s.id AND role='OWNER')
        AND NOT EXISTS(SELECT 1 FROM memberships WHERE store_id=s.id AND user_id=$2)
        AND (SELECT state FROM store_reviews WHERE store_id=s.id ORDER BY id DESC LIMIT 1)='APPROVED'
        FOR SHARE`,
        [data.store, user],
      );
      if (!allowed.rowCount) throw missing;
      const args = [key, user, data.store, data.service, data.details];
      const inserted = await db.query(
        "INSERT INTO regional_requests(id,requester,store_id,service,details) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
        args,
      );
      if (!inserted.rowCount) {
        if (
          !(
            await db.query(
              "SELECT 1 FROM regional_requests WHERE id=$1 AND requester=$2 AND store_id=$3 AND service=$4 AND details=$5",
              args,
            )
          ).rowCount
        )
          throw missing;
      } else
        await recordAudit(
          db,
          user,
          data.store,
          "regional.create",
          key,
          data.service,
        );
      return { id: key };
    }
    const buyer = data.state === "CANCELLED" || data.state === "DONE";
    const result = await db.query<{ store_id: number }>(
      `UPDATE regional_requests r SET state=$3,updated_at=now()
      WHERE id=$1 AND state=$4 AND (CASE WHEN $5 THEN requester=$2 ELSE requester<>$2 AND EXISTS(
        SELECT 1 FROM memberships m WHERE m.store_id=r.store_id AND m.user_id=$2 AND m.role='OWNER') END)
      RETURNING store_id`,
      [
        data.id,
        user,
        data.state,
        data.state === "DONE" ? "ACCEPTED" : "OPEN",
        buyer,
      ],
    );
    if (!result.rowCount) throw missing;
    await recordAudit(
      db,
      user,
      result.rows[0].store_id,
      "regional.update",
      data.id,
      data.state,
    );
    return { id: data.id };
  });
}

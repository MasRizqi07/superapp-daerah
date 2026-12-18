import { z } from "zod";
import { pool } from "./commerce";

const groups = {
  all: null,
  active: ["PENDING", "PAID", "DELIVERED"],
  disputes: ["DISPUTED"],
  completed: ["CASH", "SETTLED", "REFUNDED", "CANCELLED", "EXPIRED"],
};

export const historyQuery = z.strictObject({
  before: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(50),
  view: z.enum(["all", "active", "disputes", "completed"]).default("all"),
});

export async function buyerOrders(
  user: string,
  { before, limit, view }: z.output<typeof historyQuery>,
) {
  return (
    await pool.query(
      `SELECT o.id,o.status,o.channel,o.total,o.shipping_fee,o.fulfillment,
          o.delivery_district,o.delivery_address,o.customer_note,o.payment_method,
          o.dispute_reason,o.resolution_note,
          (SELECT json_build_object('tracking',tracking,'carrier',carrier) FROM pilot_dispatch WHERE order_id=o.id) AS shipment,
          (SELECT json_agg(event ORDER BY created_at,event) FROM pilot_payments WHERE order_id=o.id) AS payments,
          (SELECT json_agg(event ORDER BY id) FROM outbox WHERE order_id=o.id AND processed_at IS NOT NULL) AS notifications,
          CASE WHEN o.status='PAID' THEN o.pickup_code END AS pickup_code,
          o.created_at,o.expires_at,o.delivered_at,o.settled_at,
          s.name store,s.district,
          t.received AS cash_received,t.change_due,
          string_agg(i.name||' × '||i.quantity||
            CASE WHEN i.preorder_days>0 THEN ' (pre-order '||i.preorder_days||' hari)' ELSE '' END,
            ', ' ORDER BY i.product_id) detail,
          json_agg(json_build_object('name',i.name,'qty',i.quantity,'price',i.unit_price,
            'preorder_days',i.preorder_days) ORDER BY i.product_id) items
         FROM (
           SELECT id FROM orders
           WHERE user_id=$1
             AND ($2::uuid IS NULL OR (created_at,id) < (
               SELECT created_at,id FROM orders WHERE id=$2 AND user_id=$1
             ))
             AND ($3::text[] IS NULL OR status=ANY($3))
           ORDER BY created_at DESC,id DESC LIMIT $4
         ) page JOIN orders o ON o.id=page.id
         JOIN stores s ON s.id=o.store_id
         JOIN order_items i ON o.id=i.order_id
         LEFT JOIN pos_tenders t ON t.order_id=o.id
         GROUP BY o.id,s.name,s.district,t.received,t.change_due
         ORDER BY o.created_at DESC,o.id DESC`,
      [user, before ?? null, groups[view], limit],
    )
  ).rows;
}

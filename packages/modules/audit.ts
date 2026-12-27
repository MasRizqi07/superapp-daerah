import { z } from "zod";
import { Conflict, pool } from "./commerce";

export const auditQuery = z.strictObject({
  scope: z.enum(["store", "all"]).default("store"),
  prefix: z
    .enum([
      "all",
      "order.",
      "shift.",
      "product.",
      "inventory.",
      "wallet.",
      "staff.",
      "store.",
      "review.",
      "regional.",
      "webhook.",
    ])
    .default("all"),
  before: z.coerce.number().int().positive().max(2147483647).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type AuditEntry = {
  id: string;
  store_id: number | null;
  store_name: string | null;
  action: string;
  target: string;
  detail: string | null;
  created_at: string;
};

export async function listAuditLogs(
  actor: {
    user_id: string;
    role?: string;
    store_id?: number;
    operator?: boolean;
  },
  params: z.output<typeof auditQuery>,
): Promise<{ items: AuditEntry[]; next: number | null }> {
  const { scope, prefix, before, limit } = params;
  const globalView = scope === "all";
  if (globalView) {
    if (!actor.operator)
      throw new Conflict("Akses audit lintas toko memerlukan peran operator");
  } else if (actor.role !== "OWNER" || !actor.store_id) {
    throw new Conflict("Akses audit toko memerlukan peran pemilik toko");
  }

  const { rows } = await pool.query<AuditEntry>(
    `SELECT a.id::text, a.store_id, s.name AS store_name, a.action, a.target, a.detail, a.created_at
     FROM audit_logs a
     LEFT JOIN stores s ON s.id = a.store_id
     WHERE ($1::boolean OR a.store_id = $2)
       AND ($3 = 'all' OR a.action LIKE $3 || '%')
       AND ($4::bigint IS NULL OR a.id < $4)
     ORDER BY a.id DESC
     LIMIT $5`,
    [globalView, actor.store_id ?? null, prefix, before ?? null, limit + 1],
  );

  return {
    items: rows.slice(0, limit),
    next: rows.length > limit ? Number(rows[limit - 1].id) : null,
  };
}

import { z } from "zod";
import { pool } from "./commerce";

export const catalogQuery = z.strictObject({
  q: z.string().trim().max(120).default(""),
  category: z
    .enum(["Semua", "Camilan", "Hasil bumi", "Minuman"])
    .default("Semua"),
  sort: z.enum(["default", "asc", "desc"]).default("default"),
  timing: z.enum(["all", "regular", "preorder"]).default("all"),
  stock: z.enum(["0", "1"]).default("0"),
  after: z.coerce.number().int().positive().max(2147483647).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(24),
});

export async function searchCatalog(params: z.output<typeof catalogQuery>) {
  const { q, category, sort, timing, stock, after, limit } = params;
  const order =
    sort === "default"
      ? "p.id"
      : sort === "asc"
        ? "p.price,p.id"
        : "p.price DESC,p.id";
  const cursor =
    sort === "default"
      ? "p.id>$5"
      : `p.price ${sort === "asc" ? ">" : "<"} c.price OR (p.price=c.price AND p.id>$5)`;
  const { rows } = await pool.query<{ id: number }>(
    `
    SELECT p.*,f.version AS photo,s.license_deadline,s.name AS store,s.district,
           i.on_hand-i.reserved-i.allocated AS available
    FROM products p JOIN stores s ON p.store_id=s.id JOIN inventory i ON i.product_id=p.id
    LEFT JOIN product_photos f ON f.product_id=p.id
    LEFT JOIN products c ON c.id=$5
    WHERE p.active AND ($1='' OR strpos(lower(concat_ws(' ',p.name,s.name,s.district)),lower($1))>0)
      AND ($2='Semua' OR p.category=$2)
      AND ($3='all' OR ($3='preorder')=(p.preorder_days>0))
      AND (NOT $4 OR i.on_hand>i.reserved+i.allocated)
      AND ($5::int IS NULL OR ${cursor})
    ORDER BY ${order} LIMIT $6`,
    [q, category, timing, stock === "1", after ?? null, limit + 1],
  );
  return {
    items: rows.slice(0, limit),
    next: rows.length > limit ? rows[limit - 1].id : null,
  };
}

import sharp from "sharp";
import { Conflict, pool } from "./commerce";
import { sessionHash } from "./merchant";
let running = 0;
export async function imageData(value: string, product: boolean) {
  if (running >= 3)
    throw new Conflict("Server sedang memproses gambar. Coba lagi sebentar.");
  running++;
  try {
    const bytes = Buffer.from(value, "base64");
    if (
      bytes.length > 1572864 ||
      !(
        bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ||
        bytes
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      )
    )
      throw Error();
    const img = sharp(bytes, {
      limitInputPixels: 12000000,
      failOn: "warning",
    }).rotate();
    const data = await (
      product
        ? img.resize(840, 585, { fit: "cover" })
        : img.resize(1800, 1800, { fit: "inside", withoutEnlargement: true })
    )
      .webp({ quality: 84 })
      .toBuffer();
    if (data.length > 2097152) throw Error();
    return data;
  } catch {
    throw new Conflict(
      "Gunakan JPG atau PNG hingga 1,5 MiB dan 12 megapiksel.",
    );
  } finally {
    running--;
  }
}
export async function privateFile(cookie: string, id: string) {
  if (!/^\d{1,18}$/.test(id)) return;
  return (
    await pool.query(
      `SELECT f.image FROM review_files f JOIN store_reviews r ON r.id=f.review_id JOIN sessions s ON s.token_hash=$2 WHERE f.review_id=$1 AND s.verified AND s.expires_at>now() AND (r.actor=s.user_id OR EXISTS(SELECT 1 FROM operators o WHERE o.user_id=s.user_id))`,
      [id, sessionHash(cookie)],
    )
  ).rows[0]?.image;
}

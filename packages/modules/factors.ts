import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { Conflict, pool, transaction } from "./commerce";
import { digest, sessionHash } from "./merchant";
import { checkRateLimit } from "./rate-limit";

export const factorConfigured = /^[a-f\d]{64}$/i.test(
  process.env.PILOT_MFA_KEY ?? "",
);
const otp = z.string().regex(/^\d{6}$/);
const recovery = z.string().regex(/^[a-f0-9]{48}$/);
const invalid = () =>
  new Conflict("Kode tidak cocok atau sudah terpakai. Coba kode berikutnya.");

function key() {
  if (!factorConfigured) throw new Conflict("Kunci MFA server belum tersedia.");
  return Buffer.from(process.env.PILOT_MFA_KEY!, "hex");
}

function seal(secret: Buffer, user: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(user));
  return Buffer.concat([
    iv,
    cipher.update(secret),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}

function open(data: Buffer, user: string) {
  const decoder = createDecipheriv("aes-256-gcm", key(), data.subarray(0, 12));
  decoder.setAAD(Buffer.from(user));
  decoder.setAuthTag(data.subarray(-16));
  return Buffer.concat([
    decoder.update(data.subarray(12, -16)),
    decoder.final(),
  ]);
}

export function totp(secret: Buffer, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", secret).update(counter).digest();
  const value = mac.readUInt32BE(mac[19] & 15) & 0x7fffffff;
  return String(value % 1000000).padStart(6, "0");
}

function checkCode(user: string, sealed: Buffer, value: unknown, last: number) {
  checkRateLimit("otp:" + user, 6, 60_000);
  const code = otp.safeParse(value);
  if (!code.success) throw invalid();
  const secret = open(sealed, user);
  const step = Math.floor(Date.now() / 30000);
  for (const n of [step, step - 1, step + 1]) {
    if (
      n > last &&
      timingSafeEqual(Buffer.from(totp(secret, n)), Buffer.from(code.data))
    )
      return n;
  }
  throw invalid();
}

export async function factorAction(cookie: string, input: unknown) {
  const data = z
    .discriminatedUnion("action", [
      z.strictObject({ action: z.literal("start") }),
      z.strictObject({ action: z.literal("activate"), code: otp }),
      z.strictObject({ action: z.literal("rotate"), code: otp }),
    ])
    .parse(input);
  const session = sessionHash(cookie);
  return transaction(async (db) => {
    const user = (
      await db.query<{ user_id: string }>(
        "SELECT user_id FROM sessions WHERE token_hash=$1 AND verified AND expires_at>now() FOR UPDATE",
        [session],
      )
    ).rows[0]?.user_id;
    if (!user) throw new Conflict("Masuk dengan passkey terlebih dahulu.");
    if (data.action === "start") {
      const secret = randomBytes(20);
      const result = await db.query(
        `INSERT INTO account_factors(user_id,sealed,pending_session,pending_until)
         VALUES($1,$2,$3,now()+interval '10 minutes')
         ON CONFLICT(user_id) DO UPDATE SET sealed=excluded.sealed,pending_session=$3,pending_until=excluded.pending_until
         WHERE account_factors.last_step IS NULL`,
        [user, seal(secret, user), session],
      );
      if (!result.rowCount)
        throw new Conflict("Verifikasi dua langkah sudah aktif.");
      const bits = Array.from(secret, (b) =>
        b.toString(2).padStart(8, "0"),
      ).join("");
      const setupKey = bits.replace(
        /.{5}/g,
        (chunk) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[parseInt(chunk, 2)],
      );
      return { setupKey };
    }
    const row = (
      await db.query<{ sealed: Buffer; last_step: string | null }>(
        `SELECT sealed,last_step FROM account_factors WHERE user_id=$1 AND
      (($2 AND pending_session=$3 AND pending_until>now()) OR (NOT $2 AND last_step IS NOT NULL)) FOR UPDATE`,
        [user, data.action === "activate", session],
      )
    ).rows[0];
    if (!row) throw new Conflict("Mulai lagi pengaturan verifikasi.");
    const step = checkCode(user, row.sealed, data.code, Number(row.last_step));
    const recoveryCode = randomBytes(24).toString("hex");
    await db.query(
      "UPDATE account_factors SET last_step=$2,recovery_hash=$3,pending_session=NULL,pending_until=NULL WHERE user_id=$1",
      [user, step, digest(recoveryCode)],
    );
    await db.query("DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2", [
      user,
      session,
    ]);
    return { recoveryCode };
  });
}

export async function recoveryUser(value: unknown) {
  const hash = digest(recovery.parse(value));
  const user = (
    await pool.query<{ user_id: string }>(
      "SELECT user_id FROM account_factors WHERE recovery_hash=$1",
      [hash],
    )
  ).rows[0]?.user_id;
  if (!user) throw invalid();
  return user;
}

export async function verifyFactor(
  db: PoolClient,
  user: string,
  code: unknown,
  recover?: string,
) {
  const row = (
    await db.query<{
      sealed: Buffer;
      last_step: string;
      recovery_hash: string;
    }>(
      "SELECT sealed,last_step,recovery_hash FROM account_factors WHERE user_id=$1 AND last_step IS NOT NULL FOR UPDATE",
      [user],
    )
  ).rows[0];
  if (!row && !recover) return;
  if (!row || (recover && digest(recover) !== row.recovery_hash))
    throw invalid();
  if (
    !recover &&
    typeof code === "string" &&
    recovery.safeParse(code).success &&
    digest(code) === row.recovery_hash
  ) {
    await db.query("DELETE FROM account_factors WHERE user_id=$1", [user]);
    await db.query("DELETE FROM sessions WHERE user_id=$1", [user]);
    return;
  }
  const step = checkCode(user, row.sealed, code, Number(row.last_step));
  await db.query(
    "UPDATE account_factors SET last_step=$2,recovery_hash=COALESCE($3,recovery_hash) WHERE user_id=$1",
    [user, step, recover ? digest(randomBytes(24).toString("hex")) : null],
  );
}

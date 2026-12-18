import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type RegistrationResponseJSON,
  type AuthenticationResponseJSON,
} from "@simplewebauthn/server";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { Conflict, transaction, pool } from "./commerce";
import { digest, sessionHash } from "./merchant";
import { recoveryUser, verifyFactor } from "./factors";
const rpID = "localhost";
const expectedOrigin =
  process.env.PILOT_COMPOSE === "1"
    ? process.env.PILOT_TEST === "1"
      ? "http://localhost:3212"
      : "http://localhost:3211"
    : process.env.PILOT_PROTOTYPE === "1"
      ? "http://localhost:3213"
      : "http://localhost:3210";
const purpose = z.enum(["register", "login", "recover"]);
export async function options(
  cookie: string,
  action: string,
  user: string,
  input: unknown = {},
) {
  const mode = purpose.parse(action);
  if (mode === "recover")
    user = await recoveryUser(
      z.object({ recoveryCode: z.string() }).parse(input).recoveryCode,
    );
  const data =
    mode !== "login"
      ? await generateRegistrationOptions({
          rpID,
          rpName: "PasarLoka",
          userName:
            (process.env.PILOT_COMPOSE === "1"
              ? "PasarLoka Docker "
              : "PasarLoka Lokal ") + user.slice(0, 8),
          userID: new TextEncoder().encode(user),
          authenticatorSelection: {
            residentKey: "required",
            userVerification: "required",
          },
        })
      : await generateAuthenticationOptions({
          rpID,
          userVerification: "required",
        });
  await pool.query(
    "INSERT INTO challenges VALUES($1,$2,$3,now()+interval '3 minutes') ON CONFLICT(token_hash) DO UPDATE SET purpose=$2,challenge=$3,expires_at=excluded.expires_at",
    [
      sessionHash(cookie),
      mode === "recover" ? mode + ":" + user : mode,
      data.challenge,
    ],
  );
  return data;
}
export async function finish(cookie: string, action: string, input: unknown) {
  const hash = sessionHash(cookie);
  if (action === "logout") {
    await pool.query("DELETE FROM sessions WHERE token_hash=$1", [hash]);
    return "";
  }
  const mode = purpose.parse(action);
  const body = z
    .object({
      id: z.string().min(1).max(2048),
      code: z.string().max(48).optional(),
      recoveryCode: z.string().max(48).optional(),
      response: z.object({}).passthrough(),
    })
    .passthrough()
    .parse(input);
  const target =
    mode === "recover" ? await recoveryUser(body.recoveryCode) : undefined;
  const pending = (
    await pool.query(
      "DELETE FROM challenges WHERE token_hash=$1 AND purpose=$2 AND expires_at>now() RETURNING challenge",
      [hash, target ? mode + ":" + target : mode],
    )
  ).rows[0];
  if (!pending) throw new Conflict("Permintaan sudah kedaluwarsa");
  const expected = {
    expectedChallenge: pending.challenge,
    expectedOrigin,
    expectedRPID: rpID,
    requireUserVerification: true,
  };
  return transaction(async (db) => {
    const session = (
      await db.query(
        "DELETE FROM sessions WHERE token_hash=$1 AND expires_at>now() RETURNING user_id,verified",
        [hash],
      )
    ).rows[0];
    if (!session) throw new Conflict("Sesi berakhir");
    let user = session.user_id;
    const invalid = new Conflict("Passkey tidak dapat diverifikasi");
    if (mode !== "login") {
      const result = await verifyRegistrationResponse({
        ...expected,
        response: body as unknown as RegistrationResponseJSON,
      }).catch(() => {
        throw invalid;
      });
      if (!result.verified || !result.registrationInfo) throw invalid;
      const key = result.registrationInfo.credential;
      if (target) {
        user = target;
        await db.query("SELECT id FROM passkeys WHERE user_id=$1 FOR UPDATE", [
          user,
        ]);
        await verifyFactor(db, user, body.code, body.recoveryCode);
        await db.query(
          "UPDATE passkeys SET id=$1, public_key=$2, counter=$3 WHERE user_id=$4",
          [key.id, key.publicKey, key.counter, user],
        );
        await db.query("DELETE FROM sessions WHERE user_id=$1", [user]);
      } else if (
        !(
          await db.query(
            "INSERT INTO passkeys VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
            [key.id, user, key.publicKey, key.counter],
          )
        ).rowCount
      )
        throw new Conflict("Passkey sudah terdaftar");
    } else {
      const key = (
        await db.query("SELECT * FROM passkeys WHERE id=$1 FOR UPDATE", [
          body.id,
        ])
      ).rows[0];
      if (!key) throw invalid;
      const result = await verifyAuthenticationResponse({
        ...expected,
        response: body as unknown as AuthenticationResponseJSON,
        credential: {
          id: key.id,
          publicKey: new Uint8Array(key.public_key),
          counter: Number(key.counter),
        },
      }).catch(() => {
        throw invalid;
      });
      if (!result.verified) throw invalid;
      user = key.user_id;
      await verifyFactor(db, user, body.code);
      await db.query("UPDATE passkeys SET counter=$1 WHERE id=$2", [
        result.authenticationInfo.newCounter,
        key.id,
      ]);
    }
    const token = randomBytes(32).toString("hex");
    await db.query(
      "INSERT INTO sessions VALUES($1,$2,now()+interval '7 days',true)",
      [digest(token), user],
    );
    return token;
  });
}

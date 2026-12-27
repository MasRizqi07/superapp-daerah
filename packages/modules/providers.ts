import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { Conflict, changeInTx, recordAudit, transaction } from "./commerce";
import { dokuConfig } from "./config";

export class ProviderNotConfigured extends Error {}
export class WebhookUnauthorized extends Error {}

const MAX_SKEW_MS = 5 * 60 * 1000;

export function sha256Base64(rawBody: string): string {
  return createHash("sha256").update(rawBody, "utf8").digest("base64");
}

export function sha256Hex(rawBody: string): string {
  return createHash("sha256").update(rawBody, "utf8").digest("hex");
}

export function signDokuRequest(params: {
  clientId: string;
  secretKey: string;
  requestId: string;
  requestTimestamp: string;
  requestTarget: string;
  rawBody: string;
}) {
  const digestValue = sha256Base64(params.rawBody);
  const component = [
    "Client-Id:" + params.clientId,
    "Request-Id:" + params.requestId,
    "Request-Timestamp:" + params.requestTimestamp,
    "Request-Target:" + params.requestTarget,
    "Digest:" + digestValue,
  ].join("\n");
  const signature =
    "HMACSHA256=" +
    createHmac("sha256", params.secretKey)
      .update(component, "utf8")
      .digest("base64");
  return { digest: "SHA-256=" + digestValue, signature };
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

function pickHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string {
  const raw = headers[name.toLowerCase()] ?? headers[name];
  if (Array.isArray(raw)) return raw[0]?.trim() ?? "";
  return typeof raw === "string" ? raw.trim() : "";
}

export function verifyDokuSignature(params: {
  headers: Record<string, string | string[] | undefined>;
  rawBody: string;
  requestTarget: string;
  clientId: string;
  secretKey: string;
  nowMs?: number;
}) {
  const clientId = pickHeader(params.headers, "client-id");
  const requestId = pickHeader(params.headers, "request-id");
  const requestTimestamp = pickHeader(params.headers, "request-timestamp");
  const signature = pickHeader(params.headers, "signature");
  const digestHeader = pickHeader(params.headers, "digest");

  if (!clientId || !requestId || !requestTimestamp || !signature)
    throw new WebhookUnauthorized("Header tanda tangan DOKU tidak lengkap");
  if (requestId.length < 4 || requestId.length > 128)
    throw new WebhookUnauthorized("Request-Id tidak valid");
  if (!safeEqual(clientId, params.clientId))
    throw new WebhookUnauthorized("Client-Id tidak sesuai");

  const ts = Date.parse(requestTimestamp);
  const now = params.nowMs ?? Date.now();
  if (!Number.isFinite(ts) || Math.abs(now - ts) > MAX_SKEW_MS)
    throw new WebhookUnauthorized("Timestamp webhook di luar jendela aman");

  const expected = signDokuRequest({
    clientId: params.clientId,
    secretKey: params.secretKey,
    requestId,
    requestTimestamp,
    requestTarget: params.requestTarget,
    rawBody: params.rawBody,
  });

  if (digestHeader && !safeEqual(digestHeader, expected.digest))
    throw new WebhookUnauthorized("Digest payload tidak cocok");
  if (!safeEqual(signature, expected.signature))
    throw new WebhookUnauthorized("Tanda tangan HMAC tidak valid");

  return { requestId, payloadDigest: sha256Hex(params.rawBody) };
}

const dokuPayload = z.object({
  order: z.object({
    invoice_number: z.uuid(),
    amount: z.int().positive(),
  }),
  transaction: z.object({
    status: z.enum(["SUCCESS", "FAILED", "REFUNDED", "SETTLED"]),
  }),
});

const statusToAction = {
  SUCCESS: "pay",
  FAILED: "decline",
  REFUNDED: "refund",
  SETTLED: "release",
} as const;

export async function processDokuWebhook(params: {
  headers: Record<string, string | string[] | undefined>;
  rawBody: string;
  requestTarget: string;
  nowMs?: number;
}) {
  const cfg = dokuConfig();
  if (!cfg.configured)
    throw new ProviderNotConfigured(
      "Integrasi webhook DOKU belum dikonfigurasi pada lingkungan ini.",
    );

  const verified = verifyDokuSignature({
    headers: params.headers,
    rawBody: params.rawBody,
    requestTarget: params.requestTarget,
    clientId: cfg.clientId,
    secretKey: cfg.secretKey,
    nowMs: params.nowMs,
  });

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(params.rawBody);
  } catch {
    throw new Conflict("Payload webhook bukan JSON valid");
  }
  const payload = dokuPayload.parse(parsedJson);
  const orderId = payload.order.invoice_number;
  const action = statusToAction[payload.transaction.status];

  return transaction(async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      "webhook:DOKU:" + verified.requestId,
    ]);
    const prev = (
      await db.query<{
        payload_digest: string;
        status: string;
        order_id: string | null;
      }>(
        "SELECT payload_digest,status,order_id FROM provider_webhooks WHERE provider='DOKU' AND request_id=$1",
        [verified.requestId],
      )
    ).rows[0];
    if (prev) {
      if (prev.payload_digest !== verified.payloadDigest)
        throw new Conflict("Request-Id webhook sudah dipakai payload berbeda");
      return {
        ok: true,
        idempotent: true,
        orderId,
        event: payload.transaction.status,
      };
    }

    const order = (
      await db.query<{ id: string; store_id: number; total: string }>(
        "SELECT id,store_id,total FROM orders WHERE id=$1 FOR UPDATE",
        [orderId],
      )
    ).rows[0];
    if (!order) throw new Conflict("Pesanan webhook tidak ditemukan");
    if (Number(order.total) !== payload.order.amount)
      throw new Conflict("Nominal webhook tidak cocok dengan pesanan");

    const outcome = await changeInTx(db, orderId, action, "provider:doku", {
      note: "Webhook DOKU " + payload.transaction.status,
    });

    await db.query(
      `INSERT INTO provider_webhooks(provider,request_id,order_id,event,payload_digest,status)
       VALUES('DOKU',$1,$2,$3,$4,'APPLIED')`,
      [
        verified.requestId,
        orderId,
        payload.transaction.status,
        verified.payloadDigest,
      ],
    );
    await recordAudit(
      db,
      null,
      order.store_id,
      "webhook.doku",
      orderId,
      payload.transaction.status + " (" + verified.requestId.slice(0, 12) + ")",
    );

    return {
      ok: true,
      idempotent: false,
      orderId,
      status: outcome.status,
      event: payload.transaction.status,
    };
  });
}

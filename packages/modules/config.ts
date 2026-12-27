export type RuntimeMode = "local" | "sandbox" | "staging";

export const LATEST_MIGRATION = "010";

export function runtimeMode(): RuntimeMode {
  const raw = (process.env.PILOT_ENV ?? "local").trim().toLowerCase();
  if (raw === "sandbox" || raw === "staging") return raw;
  return "local";
}

export function assertDatabasePolicy(rawUrl = process.env.DATABASE_URL): URL {
  if (!rawUrl) throw Error("DATABASE_URL diperlukan");
  const url = new URL(rawUrl);
  const mode = runtimeMode();
  if (mode === "local") {
    const expectedHost = process.env.PILOT_COMPOSE === "1" ? "db" : "127.0.0.1";
    if (process.env.PILOT_LOCAL !== "1" || url.hostname !== expectedHost)
      throw Error("Local pilot only");
  }
  return url;
}

export function expectedOrigin(): string {
  const explicit = process.env.APP_ORIGIN?.trim();
  if (explicit) {
    const parsed = new URL(explicit);
    if (runtimeMode() === "staging" && parsed.protocol !== "https:")
      throw Error("Staging memerlukan APP_ORIGIN HTTPS");
    return parsed.origin;
  }
  if (process.env.PILOT_COMPOSE === "1")
    return process.env.PILOT_TEST === "1"
      ? "http://localhost:3212"
      : "http://localhost:3211";
  return process.env.PILOT_PROTOTYPE === "1"
    ? "http://localhost:3213"
    : "http://localhost:3210";
}

export function webauthnRpId(): string {
  const explicit = process.env.WEBAUTHN_RP_ID?.trim();
  if (explicit) return explicit;
  return new URL(expectedOrigin()).hostname;
}

export function cookieSecureFlag(): boolean {
  return expectedOrigin().startsWith("https://");
}

export function redisConnectionUrl(): string | null {
  const explicit = process.env.REDIS_URL?.trim();
  if (explicit) return explicit;
  return process.env.PILOT_COMPOSE === "1" ? "redis://redis:6379" : null;
}

export function apiBindHost(): string {
  const explicit = process.env.API_HOST?.trim();
  if (explicit) return explicit;
  return redisConnectionUrl() ? "0.0.0.0" : "127.0.0.1";
}

export function apiBindPort(): number {
  const raw = Number(process.env.API_PORT ?? 4210);
  return Number.isInteger(raw) && raw > 0 && raw <= 65535 ? raw : 4210;
}

export function dokuConfig() {
  const clientId = process.env.DOKU_CLIENT_ID?.trim() ?? "";
  const secretKey = process.env.DOKU_SECRET_KEY?.trim() ?? "";
  const baseUrl =
    process.env.DOKU_BASE_URL?.trim() || "https://api-sandbox.doku.com";
  const configured = clientId.length >= 4 && secretKey.length >= 16;
  return {
    configured,
    clientId,
    secretKey,
    baseUrl,
    mode: configured ? "doku_sandbox" : "local_simulator",
  } as const;
}

export function whatsappConfig() {
  const token = process.env.WHATSAPP_TOKEN?.trim() ?? "";
  const phoneId = process.env.WHATSAPP_PHONE_ID?.trim() ?? "";
  const configured = token.length >= 16 && phoneId.length >= 4;
  return {
    configured,
    phoneId,
    mode: configured ? "whatsapp_cloud" : "local_outbox",
  } as const;
}

export function shippingConfig() {
  const apiKey = process.env.SHIPPING_API_KEY?.trim() ?? "";
  const configured = apiKey.length >= 8;
  return {
    configured,
    mode: configured ? "carrier_sandbox" : "local_simulator",
  } as const;
}

export function providerReadiness() {
  const doku = dokuConfig();
  const wa = whatsappConfig();
  const ship = shippingConfig();
  const mode = runtimeMode();
  return {
    env: mode,
    payment: doku.mode,
    whatsapp: wa.mode,
    shipping: ship.mode,
    dokuWebhookReady: doku.configured,
    whatsappReady: wa.configured,
    shippingReady: ship.configured,
    publicReleaseReady: false,
  };
}

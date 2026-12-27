import { existsSync, readdirSync, readFileSync } from "node:fs";

const arg = process.argv.find((x) => x.startsWith("--target="));
const target = (arg ? arg.slice("--target=".length) : "local").toLowerCase();
if (!["local", "sandbox", "staging"].includes(target)) {
  console.error("Target tidak dikenal:", target);
  process.exit(2);
}

const checks = [];
function check(name, ok, detail, required = true) {
  checks.push({ name, ok, detail, required });
}

const sqlFiles = readdirSync("packages/database")
  .filter((f) => /^\d{3}\.sql$/.test(f))
  .sort();
const highestSql = sqlFiles.at(-1)?.slice(0, 3) ?? "";
const dbScript = readFileSync("scripts/db.mjs", "utf8");
const configSource = readFileSync("packages/modules/config.ts", "utf8");
const missingInDbScript = sqlFiles
  .map((f) => f.slice(0, 3))
  .filter((v) => !dbScript.includes('"' + v + '"'));

check(
  "Migration parity (SQL vs scripts/db.mjs)",
  missingInDbScript.length === 0 && sqlFiles.length > 0,
  missingInDbScript.length
    ? "Belum terdaftar di scripts/db.mjs: " + missingInDbScript.join(", ")
    : sqlFiles.length + " migrasi terdaftar (terbaru " + highestSql + ")",
);
check(
  "LATEST_MIGRATION parity (config.ts)",
  configSource.includes('LATEST_MIGRATION = "' + highestSql + '"'),
  "Expected " + highestSql,
);
check(
  "Node.js contract (v24.x)",
  process.versions.node.startsWith("24."),
  "Aktif: v" + process.versions.node,
);
const gitignore = existsSync(".gitignore")
  ? readFileSync(".gitignore", "utf8")
  : "";
check(
  "Secret files ignored (.env & .local)",
  gitignore.includes(".env") && gitignore.includes(".local"),
  ".gitignore melindungi .env dan .local",
);

if (target === "local") {
  const dbUrl = process.env.DATABASE_URL ?? "";
  let host = "";
  try {
    host = dbUrl ? new URL(dbUrl).hostname : "";
  } catch {
    host = "invalid";
  }
  const expectedHost = process.env.PILOT_COMPOSE === "1" ? "db" : "127.0.0.1";
  check(
    "Local loopback guard",
    !dbUrl || (process.env.PILOT_LOCAL === "1" && host === expectedHost),
    dbUrl
      ? `PILOT_LOCAL=${process.env.PILOT_LOCAL ?? ""} host=${host}`
      : "Belum memuat .env (jalankan dengan --env-file=.env untuk cek DB lokal)",
  );
  check(
    "Provider boundary (local simulation)",
    true,
    "Pembayaran, WhatsApp & ekspedisi berjalan sebagai simulasi lokal (NO-GO rilis publik)",
    false,
  );
}

if (target === "sandbox" || target === "staging") {
  const origin = process.env.APP_ORIGIN?.trim() ?? "";
  let originUrl = null;
  try {
    originUrl = origin ? new URL(origin) : null;
  } catch {
    originUrl = null;
  }
  const rpId = process.env.WEBAUTHN_RP_ID?.trim() ?? "";
  const mfaOk = /^[a-f\d]{64}$/i.test(process.env.PILOT_MFA_KEY ?? "");
  const dokuOk =
    (process.env.DOKU_CLIENT_ID?.trim().length ?? 0) >= 4 &&
    (process.env.DOKU_SECRET_KEY?.trim().length ?? 0) >= 16;
  const waOk =
    (process.env.WHATSAPP_TOKEN?.trim().length ?? 0) >= 16 &&
    (process.env.WHATSAPP_PHONE_ID?.trim().length ?? 0) >= 4;

  check(
    "APP_ORIGIN valid",
    Boolean(originUrl) &&
      (target === "sandbox" || originUrl.protocol === "https:"),
    origin || "Belum disetel",
  );
  check(
    "WEBAUTHN_RP_ID cocok dengan APP_ORIGIN",
    Boolean(originUrl && rpId && originUrl.hostname === rpId),
    rpId || "Belum disetel",
  );
  check(
    "PILOT_MFA_KEY (64 hex / 32 byte)",
    mfaOk,
    mfaOk
      ? "Terkonfigurasi (nilai disembunyikan)"
      : "Belum disetel / tidak valid",
  );
  check(
    "DOKU Sandbox/Staging credentials",
    dokuOk,
    dokuOk
      ? "Client-Id & Secret-Key terkonfigurasi"
      : "DOKU_CLIENT_ID / DOKU_SECRET_KEY belum disetel",
  );
  check(
    "WhatsApp Cloud API credentials",
    waOk,
    waOk
      ? "Token & Phone-ID terkonfigurasi"
      : "WHATSAPP_TOKEN / WHATSAPP_PHONE_ID belum disetel",
    target === "staging",
  );
  if (target === "staging") {
    const dbUrl = process.env.DATABASE_URL?.trim() ?? "";
    let dbValid = false;
    try {
      const parsed = new URL(dbUrl);
      dbValid =
        parsed.protocol.startsWith("postgres") &&
        !["127.0.0.1", "localhost"].includes(parsed.hostname);
    } catch {
      dbValid = false;
    }
    check(
      "Staging DATABASE_URL (non-loopback PostgreSQL)",
      dbValid,
      dbValid ? "Terkonfigurasi" : "Belum disetel atau masih loopback",
    );
    check(
      "Staging REDIS_URL",
      Boolean(process.env.REDIS_URL?.trim()),
      process.env.REDIS_URL ? "Terkonfigurasi" : "Belum disetel",
    );
  }
}

let failed = 0;
console.log(`=== PasarLoka Preflight (${target.toUpperCase()}) ===`);
for (const c of checks) {
  const tag = c.ok ? "PASS" : c.required ? "FAIL" : "INFO";
  if (!c.ok && c.required) failed += 1;
  console.log(`[${tag}] ${c.name} — ${c.detail}`);
}
if (failed > 0) {
  console.log(
    `RESULT: NO-GO (${failed} syarat wajib ${target} belum terpenuhi)`,
  );
  process.exit(1);
}
console.log(
  target === "local"
    ? "RESULT: LOCAL READY (rilis publik tetap NO-GO sampai staging & provider nyata diverifikasi)"
    : `RESULT: ${target.toUpperCase()} CONFIG CHECK PASSED (lanjutkan smoke test live & verifikasi kontrak provider)`,
);

> [Kembali ke README](../README.md) · [Arsitektur Sistem](ARCHITECTURE.md) · [Feature Matrix](FEATURE_MATRIX.md) · [Galeri Tampilan](GALLERY.md)

# Runbook Integrasi Sandbox & Staging: PasarLoka

Dokumen ini memisahkan secara tegas batas antara **prototipe/pilot lokal**, **uji sandbox penyedia**, **lingkungan staging**, dan **rilis publik**.

> **Prinsip utama:** *Code-ready bukan berarti release-ready.* Lolos pengujian lokal atau Docker lokal **tidak** membuktikan kesiapan transaksi uang nyata atau kepatuhan regulasi tanpa verifikasi sandbox/staging dan kontrak resmi penyedia.

---

## 1. Mode Lingkungan & Kontrak Konfigurasi

Kontrak runtime dikelola terpusat di [config.ts](../packages/modules/config.ts) dan divalidasi oleh [preflight.mjs](../scripts/preflight.mjs):

| Mode (`PILOT_ENV`) | Guard Database | Origin & WebAuthn | Cookie `Secure` & HSTS | Status Pembayaran/WA |
| :--- | :--- | :--- | :---: | :--- |
| `local` *(default)* | Wajib `PILOT_LOCAL=1` dan host `127.0.0.1` (atau `db` di Compose) | `http://localhost:3210\|3211\|3212\|3213` | Nonaktif (HTTP lokal) | Simulasi lokal |
| `sandbox` | PostgreSQL lokal/staging sandbox | `APP_ORIGIN` + `WEBAUTHN_RP_ID` | Aktif otomatis bila HTTPS | Webhook DOKU aktif bila kredensial valid |
| `staging` | PostgreSQL managed non-loopback + Redis terpisah | Wajib HTTPS `APP_ORIGIN` + `WEBAUTHN_RP_ID` cocok | Aktif (`Secure` + HSTS) | Wajib kredensial sandbox/staging terverifikasi |

Jalankan pemeriksaan sebelum deployment:

```powershell
# Validasi konsistensi migrasi, Node 24, dan konfigurasi lokal
pnpm preflight

# Validasi kelengkapan syarat sandbox (exit 1 bila kredensial belum diisi)
pnpm preflight -- --target=sandbox

# Validasi kelengkapan syarat staging (fail-closed)
pnpm preflight -- --target=staging
```

---

## 2. Persiapan Integrasi DOKU (PJP Berizin: Hold & Release / Split Settlement)

### 2.1 Syarat Non-Teknis (Sebelum Live Money)
1. Konfirmasi kontrak resmi DOKU untuk fitur **Hold & Release** dan **Split Settlement** (kanal QRIS/VA, durasi hold minimal > 24 jam masa komplain, mekanisme refund penuh/parsial, biaya MDR, dan SLA settlement).
2. Review kepatuhan regulasi yang berlaku (termasuk ketentuan penyelenggaraan PMSE / Permendag dan PJP / PBI terbaru) oleh konsultan hukum/compliance.

### 2.2 Kontrak Teknis Webhook (`POST /api/v1/webhooks/doku`)
Implementasi tersedia di [providers.ts](../packages/modules/providers.ts) dan [main.ts](../apps/api/src/main.ts), dengan tabel deduplikasi permanen `provider_webhooks` di [010.sql](../packages/database/010.sql):

- **Fail-closed:** Jika `DOKU_CLIENT_ID` atau `DOKU_SECRET_KEY` tidak terkonfigurasi, endpoint menolak semua request dengan HTTP `503`.
- **Verifikasi kriptografi:** Memverifikasi `Client-Id`, `Request-Id`, `Request-Timestamp` (jendela replay ±5 menit), `Digest` (`SHA-256=<base64>`), dan `Signature` (`HMACSHA256=<base64>` terhadap raw body exact bytes via `timingSafeEqual`).
- **Idempotensi & anti-tampering:**
  - `Request-Id` yang sama dengan `payload_digest` identik mengembalikan `{ ok: true, idempotent: true }` tanpa menggandakan jurnal.
  - `Request-Id` yang sama dengan payload berbeda ditolak HTTP `409`.
  - Nominal `order.amount` yang tidak sama persis dengan `orders.total` di database ditolak HTTP `409`.
- **Atomisitas:** Lock advisory per `request_id` + lock `orders FOR UPDATE` + perubahan status/inventaris/jurnal double-entry + insert `provider_webhooks` + `audit_logs` (`webhook.doku`) berjalan dalam satu transaksi PostgreSQL.

### 2.3 Urutan Uji Sandbox DOKU
1. Daftar akun DOKU Sandbox dan dapatkan `DOKU_CLIENT_ID` + `DOKU_SECRET_KEY`.
2. Daftarkan Notification URL staging: `https://<domain-staging>/api/v1/webhooks/doku`.
3. Isi variabel sesuai [.env.staging.example](../.env.staging.example) melalui secret manager.
4. Jalankan `pnpm preflight -- --target=staging` (harus PASS).
5. Uji 4 skenario nyata di DOKU Simulator:
   - Pembayaran `SUCCESS` -> status order menjadi `PAID`, jurnal `PJP_SIMULATED/HELD` seimbang, `pilot_reconciliation` 0 selisih.
   - Replay `Request-Id` identik -> HTTP 200 idempotent, jurnal tidak ganda.
   - Pembayaran `FAILED` -> `DECLINED` tercatat, stok reservasi tetap aman hingga expire/retry.
   - `REFUNDED` -> saldo `HELD` berbalik, stok `allocated` kembali tersedia bila status masih `PAID`.

---

## 3. Persiapan WhatsApp Cloud API & Ekspedisi

- **WhatsApp Cloud API:** Saat ini worker memproses tabel `outbox` ke `inbox` lokal tanpa koneksi keluar. Sebelum mengaktifkan pengiriman nyata:
  1. Daftarkan nomor WhatsApp Business + template pesan yang disetujui Meta (tanpa menyertakan PIN serah terima di template yang tidak terenkripsi atau log publik).
  2. Set `WHATSAPP_TOKEN` dan `WHATSAPP_PHONE_ID` pada environment worker.
  3. Tambahkan retry backoff & dead-letter alert untuk kegagalan transport HTTP sebelum produksi.
- **Ekspedisi (Lokal/Nasional/Kargo):** Saat ini `pilot_dispatch` menyimpan resi uji lokal. Untuk integrasi kurir nyata, sambungkan adapter booking resi dan tarif dinamis per kecamatan/berat di `packages/modules/providers.ts`.

---

## 4. Checklist Deployment Staging & Disaster Recovery

1. **TLS & Reverse Proxy:** Pasang reverse proxy HTTPS (Nginx/Caddy/Cloud LB) meneruskan ke `web:3210`; jangan ekspos `api:4210`, `db:5432`, atau `redis:6379` ke internet publik.
2. **WebAuthn Passkey:** Pastikan `APP_ORIGIN` (`https://...`) dan `WEBAUTHN_RP_ID` cocok persis dengan domain staging; uji registrasi/login passkey pada perangkat fisik (Android/iOS/Windows Hello), bukan hanya virtual authenticator Chrome.
3. **Manajemen Kunci MFA (`PILOT_MFA_KEY`):** Simpan 64 karakter hex di secret manager **terpisah** dari lokasi backup PostgreSQL. Kehilangan kunci membuat secret TOTP `account_factors` tidak dapat didekripsi.
4. **Backup & Restore Drill:** Jadwalkan `pg_dump -Fc` harian ke object storage terenkripsi dan lakukan uji `pg_restore` berkala (mirip pola `scripts/restore.mjs`) pada database terpisah sebelum rilis.
5. **Rollback:** Migrasi `001`–`010` bersifat aditif; pastikan kode versi sebelumnya kompatibel dengan skema terbaru sebelum rollback container, dan jangan pernah memutus volume database produksi/staging.

---

## 5. Matriks Gate Rilis (GO / NO-GO)

| Gate | Bukti yang Diperlukan | Status Saat Ini |
| :--- | :--- | :---: |
| **1. Kualitas Kode & Uji Lokal** | `pnpm lint`, `pnpm check`, `pnpm test`, `pnpm restore:test`, `pnpm build`, `pnpm e2e`, `pnpm e2e:responsive`, `pnpm bench`, `tests/prototype.mjs` | **Diverifikasi lokal** |
| **2. Docker Stack Lokal** | `docker compose config`, `node scripts/docker.mjs`, `/api/v1/health` (`migration: 010`, `worker: separate`), `node scripts/docker-test.mjs` | Lihat laporan eksekusi terbaru |
| **3. CI Remote (GitHub Actions)** | Run hijau pada exact commit SHA di `.github/workflows/ci.yml` | **Belum diverifikasi** (belum push/remote CI) |
| **4. Sandbox Provider Nyata** | DOKU Sandbox webhook nyata + rekonsiliasi 0 selisih + WA template | **NO-GO** (menunggu kredensial sandbox) |
| **5. Staging & UAT Fisik** | HTTPS staging, passkey perangkat fisik, uji beban staging, backup/restore drill | **NO-GO** (menunggu infrastruktur staging) |
| **6. Rilis Publik / Uang Nyata** | Semua Gate 1–5 hijau + review hukum/PJP/compliance | **NO-GO** |

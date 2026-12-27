> [Kembali ke README](../README.md) · [Galeri Tampilan](GALLERY.md) · [Feature Matrix](FEATURE_MATRIX.md) · [Runbook Sandbox & Staging](STAGING_AND_SANDBOX_RUNBOOK.md)

# Arsitektur Sistem & Invarian PasarLoka

Dokumen ini menjelaskan topologi runtime, siklus transaksi dan escrow 24 jam, alur webhook DOKU yang fail-closed, skema migrasi `001`-`010`, serta kontrol keamanan yang diterapkan pada `superapp-daerah` (PasarLoka).

## 1. Topologi Runtime

Aplikasi dibagi menjadi dua aplikasi utama (`apps/web` dan `apps/api`), modul domain bersama (`packages/modules`), skema migrasi SQL (`packages/database`), serta worker latar belakang untuk pemrosesan outbox, kedaluwarsa reservasi, dan pencairan otomatis escrow.

```mermaid
flowchart TD
  Browser["Browser / PWA (Next.js Client + Dexie IndexedDB + Service Worker)"]
  Web["apps/web (Next.js 16.5.2, Port 3210/3211/3213)"]
  Api["apps/api (NestJS 11 + Fastify rawBody, Port 4210)"]
  Worker["apps/api/src/worker.ts (Siklus 5 detik)"]
  Modules["packages/modules (commerce, merchant, identity, factors, audit, providers, review, regional)"]
  Pg["PostgreSQL 17/18 (Migrasi 001-010, Double-Entry Ledger, Outbox, Audit Logs)"]
  Redis["Redis 7 (Heartbeat pilot:dispatch TTL 45 detik)"]
  Doku["DOKU Sandbox Webhook (HMAC-SHA256)"]

  Browser -->|"HTTP / WebAuthn"| Web
  Web -->|"Rewrite /api/v1/*"| Api
  Doku -->|"POST /api/v1/webhooks/doku"| Api
  Api --> Modules
  Worker --> Modules
  Modules --> Pg
  Api -->|"Cek liveness worker"| Redis
  Worker -->|"Set heartbeat setiap 5 detik"| Redis
```

## 2. Siklus Pesanan Online & Escrow 24 Jam

Setiap perubahan status pesanan berjalan dalam transaksi PostgreSQL dengan penguncian baris (`SELECT ... FOR UPDATE`), memperbarui inventaris (`on_hand`, `reserved`, `allocated`), menulis jurnal double-entry berimbang (`SUM(amount) = 0`), mencatat outbox notifikasi, dan menambahkan baris append-only ke `audit_logs`.

```mermaid
stateDiagram-v2
  [*] --> PENDING: Checkout online (reservasi stok 15 menit)
  PENDING --> EXPIRED: Lewat 15 menit (worker melepas reservasi)
  PENDING --> CANCELLED: Pembeli membatalkan (reservasi dilepas)
  PENDING --> PAID: Simulasi bayar / Webhook DOKU SUCCESS (PIN 6 digit dibuat, dana HELD)
  PAID --> REFUNDED: Refund sebelum serah terima (stok kembali, jurnal balik)
  PAID --> DELIVERED: Verifikasi PIN 6 digit / konfirmasi terima (masa komplain 24 jam)
  DELIVERED --> SETTLED: Otomatis 24 jam tanpa komplain / rilis escrow (saldo siap cair)
  DELIVERED --> DISPUTED: Pembeli mengajukan komplain dalam 24 jam
  DISPUTED --> REFUNDED: Refund disetujui toko atau mediasi operator
  DISPUTED --> SETTLED: Mediasi operator meneruskan dana ke penjual
  [*] --> CASH: Penjualan langsung Kasir POS (tunai lunas)
```

## 3. Alur Webhook DOKU (Fail-Closed & Idempoten)

Endpoint `POST /api/v1/webhooks/doku` membaca raw JSON body bytes via opsi native NestJS `rawBody: true` agar perhitungan digest SHA-256 dan tanda tangan HMAC-SHA256 cocok persis dengan payload pengirim.

```mermaid
sequenceDiagram
  participant Sender as Pengirim Webhook (DOKU)
  participant Api as apps/api (/api/v1/webhooks/doku)
  participant Prov as packages/modules/providers.ts
  participant Pg as PostgreSQL (orders, provider_webhooks, ledger)

  Sender->>Api: POST raw JSON + Client-Id, Request-Id, Timestamp, Digest, Signature
  Api->>Prov: processDokuWebhook(headers, rawBody)
  alt Kredensial DOKU belum dikonfigurasi
    Prov-->>Api: ProviderNotConfigured
    Api-->>Sender: HTTP 503 (Fail-Closed)
  else Kredensial tersedia
    Prov->>Prov: Verifikasi timingSafeEqual (Client-Id, Timestamp +/-5m, Digest, HMAC-SHA256)
    alt Tanda tangan / timestamp tidak valid
      Prov-->>Api: WebhookUnauthorized
      Api-->>Sender: HTTP 401
    else Valid
      Prov->>Pg: BEGIN + pg_advisory_xact_lock(request_id)
      alt Request-Id sudah tercatat di provider_webhooks
        alt Payload digest sama
          Prov-->>Sender: HTTP 200 { ok: true, idempotent: true }
        else Payload digest berbeda
          Prov-->>Sender: HTTP 409 Conflict
        end
      else Request-Id baru
        Prov->>Pg: SELECT orders FOR UPDATE + cek nominal exact match
        Prov->>Pg: Transisi status + double-entry ledger + INSERT provider_webhooks + audit_logs
        Prov-->>Sender: HTTP 200/201 { ok: true, idempotent: false, status }
      end
    end
  end
```

## 4. Kontrol Keamanan & Invarian Keuangan

| Lapisan | Mekanisme Implementasi | File Acuan |
| :--- | :--- | :--- |
| **Autentikasi & Sesi** | Cookie `HttpOnly; SameSite=Strict` (otomatis `Secure` + HSTS saat `APP_ORIGIN` HTTPS), WebAuthn passkey (`@simplewebauthn/server`), TOTP 6 digit terenkripsi AES-256-GCM dengan AAD per `user_id`, kode pemulihan 48 hex sekali pakai, serta pencabutan sesi lain saat rotasi/aktivasi MFA. | [apps/api/src/main.ts](../apps/api/src/main.ts), [packages/modules/identity.ts](../packages/modules/identity.ts), [packages/modules/factors.ts](../packages/modules/factors.ts) |
| **Otorisasi & Separation of Duties** | Validasi peran di server untuk setiap aksi (`OWNER`, `CASHIER`, `operator`). Operator tidak dapat menyetujui pengajuan toko, memperpanjang izin OSS, atau memutus sengketa pada tokonya sendiri. | [packages/modules/review.ts](../packages/modules/review.ts), [packages/modules/commerce.ts](../packages/modules/commerce.ts), [packages/modules/audit.ts](../packages/modules/audit.ts) |
| **Idempotensi & Konkurensi** | Kunci idempotensi UUID wajib pada `checkout`, `merchant`, dan `regional`; advisory lock & `FOR UPDATE` mencegah overselling dan pencairan ganda; replay dengan payload berbeda ditolak `409`. | [packages/modules/commerce.ts](../packages/modules/commerce.ts), [packages/modules/merchant.ts](../packages/modules/merchant.ts), [packages/modules/providers.ts](../packages/modules/providers.ts) |
| **Integritas Pembukuan & Audit** | Jurnal double-entry wajib seimbang; trigger PostgreSQL `immutable()` mencegah `UPDATE`/`DELETE` pada `ledger_lines`, `store_payouts`, `audit_logs`, dan `provider_webhooks`. | [packages/database/001.sql](../packages/database/001.sql), [packages/database/010.sql](../packages/database/010.sql) |
| **Media & Upload** | Validasi magic bytes JPG/PNG, batas 1,5 MiB dan 12 megapiksel, konversi ke WebP via `sharp` dengan pembatasan konkurensi, dan kontrol akses sesi untuk lampiran privat. | [packages/modules/media.ts](../packages/modules/media.ts) |
| **Kebijakan Lingkungan** | Guard loopback lokal (`PILOT_LOCAL=1`), kontrak `LATEST_MIGRATION = "010"`, dan validasi otomatis via `pnpm preflight`. | [packages/modules/config.ts](../packages/modules/config.ts), [scripts/preflight.mjs](../scripts/preflight.mjs) |

## 5. Riwayat Migrasi Database (`packages/database/`)

Seluruh migrasi bersifat aditif dan dieksekusi berurutan oleh [scripts/db.mjs](../scripts/db.mjs) dengan lock tabel `pilot_migrations`.

| Versi | Cakupan Skema |
| :---: | :--- |
| `001` | Skema inti toko, produk, inventaris, pengguna, sesi, pesanan, item pesanan, jurnal double-entry, outbox, dan trigger `immutable()`. |
| `002` | Keanggotaan toko (`OWNER`/`CASHIER`), permintaan akses kasir, dan penyesuaian stok idempoten. |
| `003` | Kredensial passkey WebAuthn, challenge, peninjauan toko, foto produk WebP, lampiran privat, dan operator daerah. |
| `004` | Kurir lokal, metode pembayaran QRIS/VA, PIN serah terima, sengketa, shift laci kasir, escrow/pencairan saldo, dan `audit_logs`. |
| `005` | Indeks dan penyempurnaan struktur kueri operasional. |
| `006` | Indeks dan tabel pendukung riwayat/katalog. |
| `007` | Snapshot durasi pre-order pada `order_items.preorder_days`. |
| `008` | Tabel layanan daerah (`regional_requests`), catatan simulasi pembayaran/ekspedisi, dan rekonsiliasi lokal (`pilot_reconciliation`). |
| `009` | Tabel faktor autentikasi dua langkah TOTP & kode pemulihan (`account_factors`). |
| `010` | Tabel deduplikasi webhook penyedia (`provider_webhooks`) dengan trigger append-only dan indeks `audit_logs_recent_idx`. |

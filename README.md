# PasarLoka (`superapp-daerah`)

**Pilot lokal superapp perdagangan, kasir POS, escrow 24 jam, kurir lokal, dan pembinaan UMKM daerah** (wilayah contoh Banyuwangi, seluruh data fiktif).

![Node 24.20.0](https://img.shields.io/badge/Node.js-24.20.0-13583e?style=flat-square)
![pnpm 12.31.0](https://img.shields.io/badge/pnpm-12.31.0-13583e?style=flat-square)
![Next.js 16.5](https://img.shields.io/badge/Next.js-16.5.2-153e31?style=flat-square)
![NestJS 11](https://img.shields.io/badge/NestJS-11-153e31?style=flat-square)
![PostgreSQL 17/18](https://img.shields.io/badge/PostgreSQL-17%2F18-465e52?style=flat-square)
![Migrations 001-010](https://img.shields.io/badge/Migrations-001--010-993e19?style=flat-square)
![Mode Pilot Lokal](https://img.shields.io/badge/Mode-Pilot%20Lokal-723715?style=flat-square)

[Tampilan Aplikasi](#tampilan-aplikasi) · [Peran & Fitur](#peran--kapabilitas) · [Arsitektur](#arsitektur-sistem) · [Struktur Monorepo](#struktur-monorepo) · [Quick Start](#quick-start) · [API](#ringkasan-api) · [Pengujian](#pengujian--hasil-terukur) · [Dokumentasi](#indeks-dokumentasi)

> [!IMPORTANT]
> PasarLoka dijalankan pada mode **pilot lokal** (loopback, cookie 7 hari, data fiktif). Pembayaran QRIS/VA/DOKU, notifikasi WhatsApp, dan resi ekspedisi berjalan sebagai simulasi lokal tanpa pemindahan dana nyata (`publicReleaseReady: false`).

---

## Tampilan Aplikasi

Seluruh tangkapan layar berikut diambil langsung dari aplikasi yang berjalan di stack Docker Compose (migrasi `010`, data demo tanpa informasi pribadi). Lihat uraian lengkap 10 layar desktop dan mobile di [Galeri Tampilan Aplikasi](docs/GALLERY.md).

### 1. Pasar Utama & Mode Lite Hemat Kuota

![PasarLoka Desktop 1440px](docs/screenshots/pasar-desktop.png)

| Pasar Mobile (`375 px`) | Mode Lite Hemat Kuota (`375 px`) |
| :---: | :---: |
| ![Pasar Mobile 375px](docs/screenshots/pasar-mobile.png) | ![Mode Lite Mobile 375px](docs/screenshots/pasar-lite-mobile.png) |

### 2. Keranjang Kurir Lokal, PIN Serah Terima & Struk Digital

| Keranjang & Kurir Lokal (`1440 px`) | Struk Digital Siap Cetak (`1440 px`) |
| :---: | :---: |
| ![Keranjang dan Kurir](docs/screenshots/keranjang-kurir-desktop.png) | ![Dialog Struk](docs/screenshots/struk-desktop.png) |

![Pesanan, PIN Serah Terima dan Simulasi DOKU](docs/screenshots/pesanan-desktop.png)

### 3. Operasional Toko UMKM, Akun Passkey/MFA & Panel Operator Daerah

| Kasir POS, Escrow & Audit Toko (`1440 px`) | Kasir Mobile (`375 px`) |
| :---: | :---: |
| ![Dashboard Kasir Pemilik Toko](docs/screenshots/kasir-owner-desktop.png) | ![Kasir Mobile 375px](docs/screenshots/kasir-mobile.png) |

| Akun Passkey, Layanan Daerah & Grafik 7 Hari (`1440 px`) | Panel Operator Pembina UMKM (`1440 px`) |
| :---: | :---: |
| ![Akun Passkey MFA dan Layanan Daerah](docs/screenshots/akun-mfa-desktop.png) | ![Panel Operator Pembina UMKM](docs/screenshots/operator-desktop.png) |

---

## Peran & Kapabilitas

| Peran | Kapabilitas Utama |
| :--- | :--- |
| **Pembeli Lokal** | Pencarian produk/toko/kecamatan (server-side pagination mulai 25 SKU), filter kategori/stok/pre-order (`1-30 hari`), Mode Lite hemat kuota, draf keranjang offline (IndexedDB/Dexie), checkout multi-toko dengan Ambil di toko atau Kurir Lokal (Rp8.000 sekecamatan / Rp14.000 antarkecamatan), simulasi QRIS/VA/DOKU, 6 digit PIN Serah Terima, struk siap cetak & salin teks WA tanpa PIN, komplain 24 jam, dan pengajuan layanan daerah (Jastip, hasil panen, kargo, kurir lokal, BUMDes, PJP). |
| **Kasir Toko (`CASHIER`)** | Bergabung ke toko via nomor toko dan kode konfirmasi, membuka/menutup **Shift Laci Kasir** dengan perhitungan selisih otomatis, mencatat penjualan tunai POS (termasuk tombol nominal cepat `>= 44 px`), membuat resi simulasi (`LOCAL`/`NATIONAL`/`CARGO`), dan memverifikasi PIN serah terima pesanan online. |
| **Pemilik Toko (`OWNER`)** | Semua kapabilitas kasir ditambah manajemen katalog (tambah/edit SKU, harga grosir bertingkat, pre-order, arsip SKU, penyesuaian stok idempoten, unggah foto katalog WebP), manajemen tim kasir (setujui/tolak/cabut akses), dompet escrow 24 jam & tarik saldo simulasi, rekonsiliasi jurnal lokal, ekspor buku besar `.CSV`, pengajuan peninjauan toko, grafik penjualan tunai 7 hari WIB, respon layanan daerah, dan **Riwayat Audit Toko**. |
| **Operator Daerah (`operator`)** | Peninjauan pengajuan toko & lampiran privat, mediasi sengketa (`DISPUTED` -> refund pembeli atau rilis ke penjual), pantauan ekonomi/GMV UMKM per kecamatan, perpanjangan izin OSS toko, pemantauan **Status Lingkungan & Provider**, dan **Audit Lintas Toko** dengan aturan *separation of duties* (tidak dapat meninjau/memutus tokonya sendiri). |

---

## Arsitektur Sistem

Lihat detail lengkap diagram sequence webhook DOKU, kontrol keamanan, dan daftar migrasi `001`-`010` di [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```mermaid
flowchart LR
  User["Pengguna (Browser / PWA)"] -->|"HTTP / WebAuthn"| Web["apps/web (Next.js 16 + Dexie Offline)"]
  Web -->|"Rewrite /api/v1/*"| Api["apps/api (NestJS 11 + Fastify rawBody)"]
  Doku["DOKU Sandbox Webhook"] -->|"HMAC-SHA256 /api/v1/webhooks/doku"| Api
  Api --> Mod["packages/modules (commerce, merchant, identity, factors, audit, providers)"]
  Mod --> Pg["PostgreSQL 17/18 (Migrasi 001-010, Ledger, Outbox, Audit)"]
  Api -->|"Liveness Check"| Redis["Redis 7 (pilot:dispatch TTL 45s)"]
  Worker["apps/api/src/worker.ts"] -->|"Outbox, Expiry 15m, Escrow 24h"| Pg
  Worker -->|"Heartbeat 5s"| Redis
```

### Siklus Pesanan & Escrow 24 Jam

```mermaid
stateDiagram-v2
  [*] --> PENDING: Checkout online (reservasi 15 menit)
  PENDING --> EXPIRED: Waktu bayar habis
  PENDING --> CANCELLED: Pembeli batal
  PENDING --> PAID: Bayar / Webhook SUCCESS (PIN 6 digit, dana HELD)
  PAID --> REFUNDED: Refund sebelum serah terima
  PAID --> DELIVERED: Verifikasi PIN / konfirmasi terima
  DELIVERED --> SETTLED: Cair otomatis 24 jam tanpa komplain
  DELIVERED --> DISPUTED: Komplain pembeli (<= 24 jam)
  DISPUTED --> REFUNDED: Refund toko / mediasi operator
  DISPUTED --> SETTLED: Mediasi operator ke penjual
  [*] --> CASH: Penjualan tunai POS
```

---

## Stack Teknologi

- **Frontend (`apps/web`)**: Next.js `16.5.2`, React `19`, TypeScript, Dexie (IndexedDB draf offline), PWA Service Worker, Lucide icons, CSS token sesuai [Design.md](Design.md) & [design_system.md](design_system.md).
- **Backend (`apps/api`, `packages/modules`)**: NestJS `11`, Fastify adapter (`rawBody: true`), Zod `4`, `@simplewebauthn/server`, Sharp (WebP pipeline), Node.js `24.20.0`, pnpm `12.31.0`.
- **Database & Worker (`packages/database`)**: PostgreSQL `17` (Docker) / `18` (Windows lokal), 10 migrasi SQL aditif (`001`-`010`), double-entry ledger, append-only audit triggers, Redis `7`.
- **Quality & Testing**: Turborepo, ESLint, Prettier, Node Test Runner (`tsx`), Playwright (Chromium, Firefox, WebKit), GitHub Actions CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)).

---

## Struktur Monorepo

```text
superapp-daerah/
├── apps/
│   ├── api/                 # NestJS 11 + Fastify API server & background worker
│   └── web/                 # Next.js 16 PWA (Pasar, Pesanan, Kasir, Akun, Audit)
├── packages/
│   ├── database/            # Migrasi SQL aditif 001.sql sampai 010.sql
│   └── modules/             # Domain logic (commerce, merchant, identity, factors, audit, config, providers, review, regional, media)
├── scripts/                 # db, preflight, preview, prototype, operator, restore, docker, docker-test, local.ps1
├── tests/                   # Unit/DB invariants, browser E2E, cross-browser responsive, prototype, benchmark
├── docs/                    # Architecture, Gallery + screenshots, Feature Matrix, Implementation Plan, Staging Runbook
├── compose.yaml             # Stack Docker Compose (PostgreSQL 17, Redis 7, migrate, worker, api, web)
├── Dockerfile               # Multi-stage build Node 24.20.0 + pnpm 12.31.0 (non-root user node)
├── Design.md                # Identitas visual & arah desain PasarLoka
└── design_system.md         # Token warna, spasi, kontras, dan standar komponen
```

---

## Quick Start

### Opsi 1: Pilot Docker Desktop (Rekomendasi)

Prasyarat: Node `24.20.0`, pnpm `12.31.0`, dan Docker Desktop (Linux containers aktif).

```powershell
fnm use 24.20.0
node scripts/docker.mjs
docker compose ps
Invoke-RestMethod http://localhost:3211/api/v1/health
```

Buka `http://localhost:3211` (pakai host `localhost` agar WebAuthn passkey aktif). Secret lokal di `.local/docker-{admin,password,mfa}` dibuat otomatis sekali. Untuk berhenti tanpa menghapus volume data:

```powershell
docker compose stop
```

### Opsi 2: Windows Lokal (Node 24 + PostgreSQL 18)

Prasyarat: Node `24.20.0` (`fnm`), pnpm `12.31.0`, Chrome, dan PostgreSQL 18 di `C:\Program Files\PostgreSQL\18\bin`.

```powershell
fnm use 24.20.0
pnpm install --frozen-lockfile
pwsh -NoProfile -File scripts/local.ps1
pnpm db
pnpm build
pnpm preview
```

Buka `http://localhost:3210` (API pada `127.0.0.1:4210`). Hentikan PostgreSQL lokal saat selesai:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_ctl.exe" stop -D .local/data -m fast
```

### Opsi 3: Prototipe Lokal (20+ Produk Contoh & Server Pagination)

Jalankan saat port `3213` dan `4210` kosong:

```powershell
fnm use 24.20.0
pnpm install --frozen-lockfile
pwsh -NoProfile -File scripts/local.ps1
pnpm build
pnpm prototype
```

Buka `http://localhost:3213`. Mode ini menambahkan 20 produk bertanda `Contoh panen` pada database khusus `.local/prototype-db`.

---

## Variabel Lingkungan

- **Lokal:** lihat [.env.example](.env.example) (`DATABASE_URL`, `PILOT_LOCAL=1`, opsional `PILOT_MFA_KEY`, `APP_ORIGIN`, `WEBAUTHN_RP_ID`).
- **Sandbox / Staging:** lihat [.env.staging.example](.env.staging.example) dan panduan [docs/STAGING_AND_SANDBOX_RUNBOOK.md](docs/STAGING_AND_SANDBOX_RUNBOOK.md).
- Validasi kesiapan environment:
  - `pnpm preflight` (mode lokal)
  - `pnpm preflight -- --target=sandbox`
  - `pnpm preflight -- --target=staging` (fail-closed)

---

## Ringkasan API

Seluruh endpoint berada di bawah prefix `/api/v1/` (detail status & verifikasi tiap endpoint ada di [docs/FEATURE_MATRIX.md](docs/FEATURE_MATRIX.md)):

| Method & Path | Akses | Fungsi |
| :--- | :--- | :--- |
| `GET /api/v1/health` | Publik | Status DB, versi migrasi `010`, liveness worker, dan kesiapan provider |
| `GET /api/v1/catalog` & `/catalog/search` | Publik | Katalog penuh (sync offline) dan pencarian server-side terpaginasi |
| `GET /api/v1/photos/:version` | Publik | Foto produk WebP immutable |
| `POST /api/v1/session` | Publik / Cookie | Membuat sesi tamu atau memuat ringkasan akun sesuai role |
| `POST /api/v1/identity/:step/:action` | Cookie sesi | WebAuthn passkey (`register`, `login`, `recover`, `logout`) |
| `POST /api/v1/factors` | Passkey aktif | Aktivasi & rotasi TOTP MFA + kode pemulihan |
| `POST /api/v1/checkout` | Cookie sesi | Checkout online / POS atomik dengan `Idempotency-Key` |
| `GET /api/v1/orders` & `POST /orders/:id/:action` | Sesuai role | Riwayat pesanan, bayar/tolak/batal, resi, PIN serah terima, komplain, refund, rilis escrow |
| `POST /api/v1/merchant` & `GET /merchant/ledger.csv` | `OWNER` / `CASHIER` | Toko, produk, stok, kasir, shift laci, tarik saldo, dan ekspor pembukuan CSV |
| `GET /api/v1/audit` | `OWNER` / `operator` | Riwayat audit toko (`scope=store`) dan lintas toko (`scope=all`) |
| `POST /api/v1/account` & `GET /attachments/:id` | Passkey / Operator | Profil, foto produk, pengajuan/keputusan review toko, perpanjang izin OSS |
| `GET` & `POST /api/v1/regional` | Passkey aktif | Layanan daerah (Jastip, hasil panen, kurir, kargo, BUMDes, PJP) |
| `POST /api/v1/webhooks/doku` | HMAC-SHA256 | Webhook pembayaran DOKU fail-closed (`503` jika belum dikonfigurasi) |

---

## Akun Demo & Peran Operator

Tidak ada akun statis atau kredensial sensitif di dalam repository. Pengunjung otomatis menerima sesi tamu 7 hari, dapat membuka toko contoh di tab **Kasir**, dan dapat mendaftarkan passkey WebAuthn + TOTP MFA di tab **Akun**.

Untuk memberikan atau mencabut peran **Operator Daerah** pada UUID akun yang sudah memiliki passkey:

- **Docker:** `docker compose exec api node scripts/operator.mjs ID_AKUN grant` (`revoke` untuk mencabut)
- **Windows lokal:** `node --env-file=.env scripts/operator.mjs ID_AKUN grant`
- **Prototipe:** `pnpm prototype operator ID_AKUN grant`

---

## Pengujian & Hasil Terukur

Jalankan rangkaian lengkap ketika port `3210` dan `4210` kosong (dan PostgreSQL lokal aktif):

```powershell
pnpm preflight
pnpm lint
pnpm check
pnpm test
pnpm restore:test
pnpm build
pnpm e2e
pnpm exec playwright install firefox webkit
pnpm e2e:responsive
pnpm bench
node scripts/docker-test.mjs
```

<details>
<summary>Ringkasan hasil verifikasi terbaru (branch feat/overhaul-finishing)</summary>

- **Unit & DB Integration (`pnpm restore:test`):** 15/15 PASS termasuk konkurensi 1000 percobaan stok, 20 pencairan saldo paralel, verifikasi HMAC webhook DOKU, batas RBAC audit log, serta verifikasi `pg_dump`/`pg_restore` 32 tabel (MD5 parity identik).
- **E2E Browser (`pnpm e2e` & `node scripts/docker-test.mjs`):** PASS penuh dengan 0 `pageerror`/console error, mencakup unauthenticated `403`, validasi `422`, skip-link, single `<h1>`, target sentuh `>= 44 px`, offline draft, WebAuthn virtual authenticator, TOTP MFA + recovery, resi nasional, rekonsiliasi 0 selisih, dan audit log toko/operator.
- **Responsif Lintas Browser (`pnpm e2e:responsive`):** PASS pada Chromium, Firefox, dan WebKit di 8 lebar layar (`320, 360, 375, 430, 480, 768, 1024, 1440 px`) dengan 0 horizontal overflow.
- **Load Benchmark (`pnpm bench`):** 1000 permintaan katalog pada konkurensi 20 (`0` gagal, `464,6 req/s`, `p50=36,7 ms`, `p95=67,5 ms`); 100 checkout paralel memperebutkan 32 stok (`32 accepted`, `68 stockConflicts` dalam `265,5 ms`).
- **Keamanan & Audit (`pnpm audit`):** `0` kerentanan (`pnpm@12.31.0`), secret scan bersih.

</details>

---

## Indeks Dokumentasi

| Dokumen | Isi |
| :--- | :--- |
| [docs/GALLERY.md](docs/GALLERY.md) | Galeri lengkap 10 tangkapan layar aplikasi berjalan (desktop `1440 px` dan mobile `375 px`) |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Topologi runtime, state machine escrow 24 jam, sequence webhook DOKU, keamanan, dan migrasi `001`-`010` |
| [docs/FEATURE_MATRIX.md](docs/FEATURE_MATRIX.md) | Matriks status dan bukti verifikasi setiap endpoint, halaman, form, dan komponen |
| [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) | Rencana finishing dan overhaul P0/P1/P2 beserta acceptance criteria |
| [docs/STAGING_AND_SANDBOX_RUNBOOK.md](docs/STAGING_AND_SANDBOX_RUNBOOK.md) | Runbook integrasi DOKU Sandbox, WhatsApp Cloud API, staging HTTPS, dan matriks GO/NO-GO |
| [Design.md](Design.md) & [design_system.md](design_system.md) | Identitas visual Blambangan, token warna WCAG AA, tipografi, spasi, dan pedoman pengujian UI |

---

## Keterbatasan

- Seluruh transaksi pembayaran, pratinjau WhatsApp, dan resi ekspedisi berjalan sebagai simulasi lokal; tidak ada transfer uang atau pemesanan kurir sungguhan.
- Status `publicReleaseReady` pada `/api/v1/health` bernilai `false` sampai kredensial sandbox/staging resmi, domain HTTPS, uji passkey perangkat fisik, dan review kepatuhan PJP/PMSE selesai diverifikasi sesuai [docs/STAGING_AND_SANDBOX_RUNBOOK.md](docs/STAGING_AND_SANDBOX_RUNBOOK.md).
- Gunakan data fiktif tanpa informasi pribadi selama pengujian pilot lokal.

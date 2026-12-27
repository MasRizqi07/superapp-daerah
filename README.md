# PasarLoka: Pilot Lokal Superapp UMKM Daerah

PasarLoka adalah pilot lokal superapp perdagangan dan layanan UMKM daerah (dengan contoh wilayah Banyuwangi dan seluruh data bersifat fiktif). Aplikasi menggabungkan pasar online, kasir toko (POS), escrow 24 jam, kurir lokal daerah, layanan daerah (Jastip, hasil panen, kargo, BUMDes, PJP), autentikasi passkey WebAuthn dengan TOTP MFA, dan panel operator pembina UMKM. Server dibatasi ke loopback, sesi terikat cookie 7 hari, dan tidak ada pemindahan uang nyata.

## Tampilan Aplikasi (Data Demo Lokal)

| Pasar Desktop (`1440 px`) | Pasar Mobile (`375 px`) |
| :---: | :---: |
| ![PasarLoka Desktop](docs/screenshots/pasar-desktop.png) | ![PasarLoka Mobile](docs/screenshots/pasar-mobile.png) |

| Pesanan & PIN Serah Terima | Operasional Kasir (POS) |
| :---: | :---: |
| ![Pesanan & Struk](docs/screenshots/pesanan-desktop.png) | ![Kasir Toko](docs/screenshots/kasir-desktop.png) |

## Fitur Utama

- **Pasar & Logistik Kurir Lokal**: Pencarian produk/toko/kecamatan (server-side keyset pagination mulai 25 produk via `GET /api/v1/catalog/search`), harga grosir bertingkat, label Pre-Order (`1-30 hari`) dengan validasi durasi `expectedPreorderDays`, Mode Lite hemat kuota, serta pilihan Ambil di toko (Gratis) atau Kurir Lokal Daerah (tarif otomatis sekecamatan Rp8.000 / antarkecamatan Rp14.000) dengan simulasi QRIS Dinamis atau Virtual Account Daerah.
- **Struk Digital & PIN Serah Terima**: Dialog Struk siap cetak (thermal / browser print) dan salin teks ringkasan WhatsApp tanpa menyertakan PIN. Pesanan online berstatus `PAID` menghasilkan 6 digit PIN Serah Terima untuk diverifikasi oleh pemilik/kasir saat serah terima.
- **Operasional Kasir (POS) & Rekonsiliasi Shift**: Buka/tutup Shift Laci Kasir (modal kas awal vs uang fisik akhir shift untuk menghitung selisih otomatis), pencatatan penjualan tunai dengan tombol nominal cepat (`44 px`), verifikasi PIN pesanan masuk, serta pembuatan resi simulasi (`LOCAL`, `NATIONAL`, `CARGO`).
- **Manajemen Katalog, Escrow 24 Jam & Pembukuan CSV**: Tambah/edit SKU, pengaturan Pre-Order, arsipkan produk, pemantauan Dana Tertahan (Escrow) yang otomatis cair (`SETTLED`) setelah 24 jam diterima tanpa komplain, rekonsiliasi jurnal lokal, tarik saldo simulasi, ekspor jurnal double-entry (`.CSV` di `/api/v1/merchant/ledger.csv`), dan **Riwayat Audit Toko** (`GET /api/v1/audit`).
- **Akun Passkey, TOTP MFA & Layanan Daerah**: Registrasi/login/pemulihan passkey WebAuthn, verifikasi dua langkah TOTP 6 digit + kode pemulihan sekali pakai, unggah foto katalog WebP, pengajuan peninjauan toko beserta lampiran privat, grafik omzet tunai 7 hari WIB, serta permintaan layanan daerah (Jastip, hasil panen, kargo, kurir lokal, kerja sama BUMDes, informasi agen PJP).
- **Panel Operator Daerah**: Antrean peninjauan toko, mediasi sengketa (`DISPUTED` -> refund pembeli atau cair ke penjual), pantauan GMV per kecamatan, perpanjangan masa izin OSS toko, pemantauan **Status Lingkungan & Provider**, dan **Audit Lintas Toko (Operator)** dengan prinsip *separation of duties*.
- **Persiapan Sandbox & Staging**: Endpoint webhook DOKU (`POST /api/v1/webhooks/doku`) menerapkan verifikasi tanda tangan HMAC-SHA256 atas raw body bytes, jendela replay timestamp ±5 menit, validasi nominal, deduplikasi `provider_webhooks` (migrasi `010`), dan fail-closed (`503`) bila kredensial sandbox belum dikonfigurasi.

## Stack Teknologi

- **Frontend (`apps/web`)**: Next.js `16.5.2`, React `19`, TypeScript, Dexie (IndexedDB draf offline), PWA Service Worker, Lucide icons, CSS kustom sesuai [Design.md](Design.md) dan [design_system.md](design_system.md).
- **Backend (`apps/api`, `packages/modules`)**: NestJS `11` + Fastify adapter (`rawBody: true`), Zod `4`, `@simplewebauthn/server`, Sharp (konversi foto ke WebP), Node.js `24.20.0`, pnpm `12.31.0`.
- **Data & Background Worker (`packages/database`)**: PostgreSQL `17` (Docker) / `18` (Windows lokal) dengan 10 migrasi SQL aditif (`001`-`010`), jurnal double-entry, append-only audit log, serta Redis `7` untuk liveness worker terpisah (`apps/api/src/worker.ts`).
- **QA & Build**: Turborepo, ESLint, Prettier, Node Test Runner (`tsx`), Playwright (Chromium, Firefox, WebKit).

## Arsitektur Sistem

```mermaid
flowchart LR
  User["Pengguna (Browser / PWA)"] -->|HTTP 3210/3211/3213| Web["apps/web (Next.js 16 + Dexie Offline)"]
  Web -->|"Rewrite /api/v1/*"| Api["apps/api (NestJS 11 + Fastify)"]
  Provider["DOKU Sandbox Webhook"] -->|"POST /api/v1/webhooks/doku (HMAC-SHA256)"| Api
  Api --> Modules["packages/modules (commerce, merchant, identity, factors, audit, providers)"]
  Modules --> Pg["PostgreSQL (Migrasi 001-010, Ledger, Outbox, Audit)"]
  Api -->|Liveness Check| Redis["Redis 7 (pilot:dispatch TTL 45s)"]
  Worker["apps/api/src/worker.ts"] -->|"Outbox, Expiry 15m, Escrow 24h"| Pg
  Worker -->|Heartbeat 5s| Redis
```

## Setup & Menjalankan Aplikasi

### 1. Pilot Docker Desktop (Rekomendasi)

Prasyarat: Node `24.20.0`, pnpm `12.31.0`, dan Docker Desktop dengan Linux containers aktif.

```powershell
fnm use 24.20.0
node scripts/docker.mjs
docker compose ps
Invoke-RestMethod http://localhost:3211/api/v1/health
```

Buka `http://localhost:3211` (pakai host `localhost` agar WebAuthn passkey bekerja). Hanya port web yang dipublikasikan ke loopback. Docker memakai PostgreSQL 17 pada volume `pasarloka_data` dan membuat secret lokal di `.local/docker-{admin,password,mfa}` secara otomatis. Untuk berhenti tanpa membuang data gunakan `docker compose stop`.

### 2. Menjalankan pada Windows Lokal

Prasyarat: Node `24.20.0` (`fnm`), pnpm `12.31.0`, Chrome, dan PostgreSQL 18 di `C:\Program Files\PostgreSQL\18\bin`.

```powershell
fnm use 24.20.0
pnpm install --frozen-lockfile
pwsh -NoProfile -File scripts/local.ps1
pnpm db
pnpm build
pnpm preview
```

Buka `http://localhost:3210` (API di `127.0.0.1:4210`). Hentikan klaster PostgreSQL lokal jika tidak dipakai lagi:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_ctl.exe" stop -D .local/data -m fast
```

### 3. Prototipe Lokal (20+ Produk Contoh & Pagination Server)

Jalankan ketika port `3213` dan `4210` kosong:

```powershell
fnm use 24.20.0
pnpm install --frozen-lockfile
pwsh -NoProfile -File scripts/local.ps1
pnpm build
pnpm prototype
```

Buka `http://localhost:3213`. Prototipe membuat database khusus di `.local/prototype-db` dengan 20 produk tambahan bertanda `Contoh panen` dan cookie `pilot_demo`.

## Variabel Lingkungan

- Lokal: salin dan sesuaikan [.env.example](.env.example) (`DATABASE_URL`, `PILOT_LOCAL=1`, opsional `PILOT_MFA_KEY`). Skrip `scripts/local.ps1` membuat `.env` lokal otomatis bila belum ada.
- Sandbox / Staging: lihat template [.env.staging.example](.env.staging.example) dan panduan lengkap [Runbook Integrasi Sandbox & Staging](docs/STAGING_AND_SANDBOX_RUNBOOK.md). Validasi kesiapan environment dengan:
  - `pnpm preflight` (lokal)
  - `pnpm preflight -- --target=sandbox`
  - `pnpm preflight -- --target=staging` (fail-closed)

## Pengujian & Verifikasi Lengkap

Jalankan ketika port `3210` dan `4210` kosong (dan PostgreSQL lokal aktif):

```powershell
pnpm preflight
pnpm lint
pnpm check
pnpm test
pnpm restore:test
pnpm build
pnpm e2e
pnpm e2e:responsive
pnpm bench
```

Untuk pengujian lintas browser pertama kali, unduh binary Playwright terlebih dahulu:

```powershell
pnpm exec playwright install firefox webkit
```

Untuk pengujian stack Docker terisolasi pada port `3212` (otomatis membersihkan volume ujinya sendiri; jangan jalankan `compose.test.yaml` langsung pada proyek utama):

```powershell
node scripts/docker-test.mjs
```

## Akun Demo & Pemberian Peran Operator

Tidak ada akun produksi atau kredensial statis yang ditanamkan di repo. Pengunjung otomatis mendapatkan sesi tamu terikat cookie 7 hari, dapat membuka toko contoh di tab **Kasir**, dan dapat mendaftarkan passkey WebAuthn + TOTP MFA di tab **Akun**.

Untuk memberi peran Operator Daerah pada UUID akun yang sudah memiliki passkey (terlihat di tab **Akun**):

- Docker: `docker compose exec api node scripts/operator.mjs ID_AKUN grant` (`revoke` untuk mencabut)
- Windows lokal: `node --env-file=.env scripts/operator.mjs ID_AKUN grant`
- Prototipe: `pnpm prototype operator ID_AKUN grant`

Operator tidak dapat meninjau pengajuan, memperpanjang izin, atau memutus sengketa pada tokonya sendiri (*separation of duties*).

## Dokumen Terkait

- [Identitas Visual PasarLoka](Design.md) dan [Sistem Desain](design_system.md)
- [Feature Matrix](docs/FEATURE_MATRIX.md) dan [Implementation Plan](docs/IMPLEMENTATION_PLAN.md)
- [Runbook Integrasi Sandbox & Staging](docs/STAGING_AND_SANDBOX_RUNBOOK.md)

## Keterbatasan

- Semua transaksi pembayaran (QRIS/VA/DOKU), notifikasi WhatsApp, dan resi ekspedisi berjalan sebagai simulasi lokal.
- Status `publicReleaseReady` pada `/api/v1/health` bernilai `false` secara sengaja hingga kredensial sandbox/staging resmi, HTTPS, uji passkey perangkat fisik, dan tinjauan kepatuhan regulasi PJP/PMSE selesai diverifikasi.
- Gunakan data fiktif tanpa informasi pribadi selama pilot lokal.

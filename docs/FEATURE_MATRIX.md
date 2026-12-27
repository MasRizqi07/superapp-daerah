> [Kembali ke README](../README.md) · [Galeri Tampilan](GALLERY.md) · [Arsitektur Sistem](ARCHITECTURE.md) · [Implementation Plan](IMPLEMENTATION_PLAN.md)

# Feature Matrix PasarLoka (`superapp-daerah`)

Inventaris menyeluruh endpoint API, halaman, komponen, form, tombol, dan infrastruktur pada branch `feat/overhaul-finishing` (perbandingan Baseline Fase 0 vs status terverifikasi pasca Fase 2 sampai Fase 5).

## Ringkasan Verifikasi Akhir

- **Runtime:** Node `v24.20.0`, pnpm `12.31.0`, PostgreSQL `18.7` (lokal) & PostgreSQL `17` + Redis `7` (Docker Compose).
- **Checks hijau:** `pnpm preflight`, `pnpm lint`, `pnpm check`, `pnpm test` (15/15 PASS), `pnpm restore:test` (32 tabel MD5 parity PASS), `pnpm build`, `pnpm e2e`, `pnpm e2e:responsive` (Chromium, Firefox, WebKit pada lebar `320, 360, 375, 430, 480, 768, 1024, 1440 px`), `pnpm bench` (1000 req 0 failure, 100 concurrent checkout = 32 accepted / 68 conflict), `tests/prototype.mjs`, `pnpm audit` (0 vulnerabilities), dan `node scripts/docker-test.mjs`.

## 1. Inventaris Endpoint API (`apps/api/src/main.ts`)

| Endpoint | Role / Auth | Fungsi | Baseline (Fase 0) | Status Akhir | Bukti Verifikasi |
| :--- | :--- | :--- | :---: | :---: | :--- |
| `GET /api/v1/health` | Publik | Cek DB, migrasi `010`, worker Redis, dan kesiapan provider | BROKEN | **WORKS** | `tests/browser.mjs`, `tests/prototype.mjs`, `Invoke-RestMethod http://localhost:3211/api/v1/health` |
| `POST /api/v1/webhooks/doku` | HMAC-SHA256 (fail-closed) | Webhook pembayaran DOKU dengan raw body digest & deduplikasi | MISSING | **WORKS** | `tests/browser.mjs` (503 fail-closed), `tests/commerce.test.ts` (HMAC, replay, amount guard, refund, ledger balance) |
| `GET /api/v1/audit` | `OWNER` / `operator` | Riwayat audit toko & lintas toko + filter prefix & cursor | MISSING | **WORKS** | `tests/browser.mjs` (403 unauth/owner-all, 422 limit, 200 owner-store & operator-all), `tests/commerce.test.ts` |
| `POST /api/v1/session` | Tamu / Passkey / Role | Membuat/memuat sesi cookie (`Secure` saat HTTPS) & `providers` operator | BROKEN | **WORKS** | `tests/browser.mjs`, `apps/api/src/main.ts` |
| `GET /api/v1/catalog` | Publik | Katalog produk aktif untuk sinkronisasi awal & offline | WORKS | **WORKS** | `pnpm bench` (1000/1000 OK), `tests/browser.mjs` |
| `GET /api/v1/catalog/search` | Publik | Pencarian server-side + filter kategori, stok, pre-order, sort, cursor | WORKS | **WORKS** | `tests/prototype.mjs`, `tests/browser.mjs` (422 invalid limit), `tests/commerce.test.ts` |
| `GET /api/v1/photos/:version` | Publik | Foto katalog WebP immutable | WORKS | **WORKS** | `tests/browser.mjs` (`200 image/webp`) |
| `GET /api/v1/attachments/:id` | Pemilik / Operator | Lampiran privat peninjauan toko | WORKS | **WORKS** | `tests/browser.mjs` (200 owner/operator, 404 unauthorized) |
| `GET /api/v1/merchant/ledger.csv` | `OWNER` | Ekspor buku besar double-entry CSV | WORKS | **WORKS** | `tests/browser.mjs` (200 owner, 403 non-owner/unauth) |
| `POST /api/v1/checkout` | Terautentikasi | Checkout ONLINE / POS atomik & idempoten | WORKS | **WORKS** | `tests/commerce.test.ts`, `tests/browser.mjs` (403 unauth, 422 empty, 409 wrong store), `pnpm bench` |
| `GET /api/v1/orders` | Terautentikasi | Riwayat pesanan pembeli + filter & pagination | WORKS | **WORKS** | `tests/browser.mjs` (403 unauth, 422 limit), `tests/responsive.mjs` |
| `POST /api/v1/orders/:id/:action` | Sesuai role | Transisi pesanan (`pay`, `decline`, `cancel`, `ship`, `pickup`, `dispute`, `refund`, `release`) | WORKS | **WORKS** | `tests/browser.mjs`, `tests/commerce.test.ts` |
| `POST /api/v1/merchant` | Terautentikasi / `OWNER` / `CASHIER` | Toko, produk, stok, kasir, shift laci, tarik saldo | WORKS | **WORKS** | `tests/browser.mjs`, `tests/commerce.test.ts` |
| `POST /api/v1/account` | Passkey terverifikasi | Profil, foto produk, ajukan/tinjau toko, perpanjang izin OSS | WORKS | **WORKS** | `tests/browser.mjs` (403 unauth, 201 upload, review approval) |
| `GET /api/v1/regional` | Passkey terverifikasi | Daftar toko disetujui & layanan daerah | WORKS | **WORKS** | `tests/browser.mjs` (403 unauth, Jastip lifecycle) |
| `POST /api/v1/regional` | Passkey terverifikasi | Buat/ubah status layanan daerah | WORKS | **WORKS** | `tests/browser.mjs`, `tests/commerce.test.ts` |
| `POST /api/v1/factors` | Passkey terverifikasi | Aktivasi & rotasi TOTP MFA + recovery code | WORKS | **WORKS** | `tests/browser.mjs` (403 unauth, full TOTP + recovery), `tests/commerce.test.ts` |
| `POST /api/v1/identity/:step/:action` | Terautentikasi | Passkey WebAuthn register, login, recover, logout (`Secure` saat HTTPS) | BROKEN | **WORKS** | `tests/browser.mjs` (virtual authenticator register/login/logout/recover + replay reject) |

## 2. Inventaris Halaman, Komponen, Form, dan Tombol (`apps/web/app/`)

| Area UI | Elemen / Alur | Baseline (Fase 0) | Status Akhir | Bukti Verifikasi |
| :--- | :--- | :---: | :---: | :--- |
| Shell & Navigasi (`page.tsx`) | Skip-link, header brand, `<nav aria-label>`, 4 tab, tombol `Lite`, `Keranjang`/`Draf`, banner status, single `<h1>` di semua tab & Mode Lite | WORKS | **WORKS** | `tests/browser.mjs` (skip-link, single `h1`, anchor + Back, reload, 0 pageerror) |
| Pasar & Katalog (`catalog.tsx`, `page.tsx`) | Hero Blambangan (CTA `"Lihat produk hari ini"`), search, filter kategori/stok/pre-order/sort, reset filter, pagination, counter `+`/`-` | WORKS | **WORKS** | `tests/responsive.mjs` (3 engine x 8 lebar), `tests/prototype.mjs`, `contrast-check.py` (semua token >= 4.5:1) |
| Keranjang & Checkout Dialog (`page.tsx`) | Pilih toko, pengiriman (`PICKUP`/`COURIER`), alamat, pembayaran (`QRIS`/`VA`), catatan, POS tunai + quick-cash `>= 44 px`, `Buat pesanan`, `Catat penjualan`, `Kosongkan toko ini` | BROKEN | **WORKS** | `tests/browser.mjs` (cek seluruh tombol terlihat >= 44 px), `tests/responsive.mjs` (retry idempotency & Escape) |
| Pesanan & Struk (`orders-view.tsx`, `receipt.tsx`) | Filter status, simulasi DOKU (`Simulasi bayar`, `Uji pembayaran ditolak`, `Simulasi refund`), `Batalkan`, `Konfirmasi diterima`, `Ajukan komplain`, dialog `Struk` (`Cetak struk`, `Salin teks WA`), pagination | WORKS | **WORKS** | `tests/browser.mjs`, `tests/responsive.mjs` (kontras >= 4.5:1, salin WA tanpa PIN) |
| Kasir & Operasional Toko (`shop.tsx`, `audit-panel.tsx`) | Buka toko, gabung kasir, shift laci, pesanan masuk (resi, PIN 6 digit, refund, cair escrow), dompet & tarik saldo + rekonsiliasi + CSV, tim kasir, tambah/edit produk & stok, **Riwayat audit toko** | MISSING | **WORKS** | `tests/browser.mjs` (muat audit toko & verifikasi `Resi pengiriman dibuat`), `tests/responsive.mjs` |
| Akun, Passkey, MFA & Layanan Daerah (`profile.tsx`, `regional.tsx`) | Passkey register/login/recover/logout, profil, TOTP MFA + recovery, layanan daerah, peninjauan toko & foto katalog, grafik omzet 7 hari | WORKS | **WORKS** | `tests/browser.mjs` |
| Panel Operator Daerah (`profile.tsx`, `audit-panel.tsx`) | Antrean peninjauan toko, mediasi sengketa, pantauan GMV kecamatan, perpanjang izin OSS, **Status lingkungan & provider**, **Audit lintas toko (Operator)** | MISSING | **WORKS** | `tests/browser.mjs` (verifikasi status provider & muat audit lintas toko `Keputusan peninjauan toko`) |

## 3. Infrastruktur, Runtime, dan Dokumentasi

| Komponen | Baseline (Fase 0) | Status Akhir | Bukti Verifikasi |
| :--- | :---: | :---: | :--- |
| Worker (`apps/api/src/worker.ts`) | BROKEN | **WORKS** | Menggunakan `redisConnectionUrl()`, teruji di `docker-test.mjs` (`worker: separate`) |
| Next.js Rewrite (`apps/web/next.config.mjs`) | BROKEN | **WORKS** | Mendukung `API_INTERNAL_URL`, teruji di lokal & Docker Compose |
| Docker Compose & Image (`Dockerfile`, `compose.yaml`) | UNVERIFIED | **WORKS** | `node scripts/docker.mjs` + `node scripts/docker-test.mjs` PASS (`pnpm@12.31.0`) |
| Keamanan & Dependency (`package.json`, `.env.example`) | BROKEN | **WORKS** | `pnpm audit` = 0 vulnerabilities, secret scan = 0 temuan, `.env.example` lengkap |
| Dokumentasi (`README.md`, `docs/`, `docs/screenshots/`) | BROKEN | **WORKS** | Screenshot live desktop & mobile, Mermaid architecture, 0 em dash, langkah clean clone terverifikasi |

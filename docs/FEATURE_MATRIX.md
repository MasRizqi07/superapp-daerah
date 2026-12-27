# Feature Matrix PasarLoka (`superapp-daerah`)

Baseline audit Fase 0 pada branch `feat/overhaul-finishing` (parent commit `df19b522265c42ce4a1a0587e1202ede362022b3`, setelah pemulihan `apps/api` dan `apps/web` dari `HEAD` dengan mempertahankan seluruh pekerjaan migrasi `010` di `packages/modules/`, `packages/database/010.sql`, `scripts/`, dan `tests/`).

## Ringkasan Baseline Teknis

- **Runtime:** Node `v24.20.0` (via `fnm`), pnpm `12.8.1`, PostgreSQL `18.7` (lokal port `55438`) dan PostgreSQL `17` + Redis `7` (Docker Compose).
- **Baseline checks:**
  - `pnpm install --frozen-lockfile`: PASS (exit 0)
  - `pnpm preflight`: PASS (exit 0, `LOCAL READY`)
  - `pnpm lint`: PASS (exit 0)
  - `pnpm check`: PASS (exit 0)
  - `pnpm test`: PASS (exit 0, 15/15 unit & DB integration tests)
  - `pnpm build`: PASS (exit 0, `api` + `web`)
  - `pnpm e2e`: FAIL (exit 1, `AssertionError: '009' !== '010'` pada `GET /api/v1/health`)

## 1. Inventaris Endpoint API (`apps/api/src/main.ts`)

| Endpoint | Role / Auth | Fungsi | Status Baseline | Catatan Bukti |
| :--- | :--- | :--- | :---: | :--- |
| `GET /api/v1/health` | Publik | Cek kesiapan DB, migrasi terbaru, Redis/worker, dan provider | **BROKEN** | Masih mengecek migrasi `'009'` dan tidak mengembalikan objek `providers` (`apps/api/src/main.ts:95-106`, gagal di `tests/browser.mjs:35`). |
| `POST /api/v1/webhooks/doku` | Signed HMAC-SHA256 | Menerima notifikasi pembayaran DOKU (fail-closed `503` jika belum dikonfigurasi) | **MISSING** | Modul `processDokuWebhook` sudah ada di `packages/modules/providers.ts` dan lolos unit test, tetapi route belum dipasang di `apps/api/src/main.ts` (diuji di `tests/browser.mjs:37-40`). |
| `GET /api/v1/audit` | `OWNER` (`scope=store`) / `operator` (`scope=all`) | Riwayat audit toko & lintas toko dengan filter prefix dan cursor pagination | **MISSING** | Modul `listAuditLogs` sudah ada di `packages/modules/audit.ts` dan lolos unit test, tetapi route belum dipasang di `apps/api/src/main.ts`. |
| `POST /api/v1/session` | Tamu / Passkey / Owner / Cashier / Operator | Membuat/memuat sesi cookie dan ringkasan peran | **BROKEN** | Belum memakai `cookieSecureFlag()` untuk HTTPS staging dan belum menyertakan `providers: providerReadiness()` untuk panel operator (`apps/api/src/main.ts:220-252`). |
| `GET /api/v1/catalog` | Publik | Daftar produk aktif untuk sinkronisasi awal & draf offline | **WORKS** | Teruji di build dan `scripts/e2e.mjs` probe. |
| `GET /api/v1/catalog/search` | Publik | Pencarian server-side dengan filter kategori, stok, pre-order, sort, dan cursor | **WORKS** | Teruji di unit test `commerce.test.ts` (catalog keyset ties). |
| `GET /api/v1/photos/:version` | Publik | Mengirim foto katalog berformat WebP immutable | **WORKS** | Terverifikasi di `apps/api/src/main.ts:108-120`. |
| `GET /api/v1/attachments/:id` | Pemilik pengajuan / Operator | Mengirim lampiran privat review toko | **WORKS** | Otorisasi berbasis session terverifikasi di `packages/modules/media.ts:43-50`. |
| `GET /api/v1/merchant/ledger.csv` | `OWNER` | Ekspor jurnal double-entry ke CSV | **WORKS** | Teruji di `commerce.test.ts` (`ledgerCsv`). |
| `POST /api/v1/checkout` | Terautentikasi (cookie sesi) | Membuat pesanan ONLINE / POS secara atomik & idempoten | **WORKS** | Teruji di `commerce.test.ts` (1000 concurrent attempts, idempotency). |
| `GET /api/v1/orders` | Terautentikasi | Riwayat pesanan pembeli dengan filter `view` & pagination `before` | **WORKS** | Teruji di `commerce.test.ts`. |
| `POST /api/v1/orders/:id/:action` | Sesuai role (`pay`, `decline`, `cancel`, `ship`, `pickup`, `dispute`, `refund`, `release`) | Transisi status pesanan, PIN serah terima, resi, sengketa, escrow | **WORKS** | Teruji di `commerce.test.ts` termasuk otorisasi & separation of duties. |
| `POST /api/v1/merchant` | Terautentikasi / `OWNER` / `CASHIER` | Daftar toko, tambah/edit produk, stok, kasir, shift laci, pencairan saldo | **WORKS** | Teruji di `commerce.test.ts` termasuk replay guard & concurrent payouts. |
| `POST /api/v1/account` | Passkey terverifikasi | Update profil, foto produk, pengajuan review toko, keputusan review, perpanjang OSS | **WORKS** | Terverifikasi di `packages/modules/review.ts`. |
| `GET /api/v1/regional` | Passkey terverifikasi | Daftar toko disetujui & permintaan layanan daerah | **WORKS** | Teruji di `commerce.test.ts`. |
| `POST /api/v1/regional` | Passkey terverifikasi | Membuat/memperbarui permintaan Jastip/Panen/Kurir/Kargo/BUMDes/PJP | **WORKS** | Teruji di `commerce.test.ts`. |
| `POST /api/v1/factors` | Passkey terverifikasi | Aktivasi & rotasi TOTP MFA + kode pemulihan | **WORKS** | Teruji di `commerce.test.ts`. |
| `POST /api/v1/identity/:step/:action` | Terautentikasi | WebAuthn passkey register, login, recover, logout | **BROKEN** | Cookie login/recover belum menerapkan `cookieSecureFlag()` untuk mode HTTPS staging (`apps/api/src/main.ts:209-216`). |

## 2. Inventaris Halaman, Komponen, Form, dan Tombol (`apps/web/app/`)

| Area UI | Elemen / Alur | Status Baseline | Catatan Bukti |
| :--- | :--- | :---: | :--- |
| Shell & Navigasi (`page.tsx`) | Header brand, 4 tab navigasi (`Pasar`, `Pesanan`, `Kasir`, `Akun`), tombol `Lite`, tombol `Keranjang`/`Draf`, banner status koneksi, error boundary | **WORKS** | Perlu perbaikan aksesibilitas: skip link, `aria-label` pada `<nav>`, `aria-hidden="true"` pada ikon dekoratif, dan `<h1>` tunggal konsisten di Mode Lite & Kasir (`apps/web/app/page.tsx`). |
| Pasar & Katalog (`catalog.tsx`, `page.tsx`) | Hero Blambangan, cari produk, filter kategori (`Semua`, `Hasil bumi`, `Camilan`, `Minuman`), filter `Stok tersedia`, select `Pesanan` (pre-order), select `Urutkan`, tombol `Reset filter`, pagination `Produk sebelumnya`/`berikutnya`, counter `+`/`-` | **WORKS** | Kontras seluruh token lulus WCAG AA (terukur via `contrast-check.py`). Perlu pastikan CTA hero spesifik dan seluruh state loading/empty/error jelas. |
| Keranjang & Checkout Dialog (`page.tsx`) | Pilih toko (multi-toko), pilih pengiriman (`PICKUP`/`COURIER`), pilih kecamatan & alamat, pilih pembayaran (`QRIS`/`VA`), catatan, tombol `Buat pesanan`, `Kosongkan toko ini`, POS tunai + tombol cepat (`Uang pas`, `50rb+`, `100rb+`), `Catat penjualan` | **BROKEN** | Target sentuh `.quick-cash button` (`min-height: 34px`) dan `.checkout-opts label` (`min-height: 42px`) di bawah standar minimum `44px` (`apps/web/app/style.css:728,749`). |
| Pesanan & Struk (`orders-view.tsx`, `receipt.tsx`) | Filter `Semua`/`Aktif`/`Sengketa`/`Selesai`, simulasi DOKU (`Simulasi bayar`, `Uji pembayaran ditolak`, `Simulasi refund`), `Batalkan`, `Konfirmasi diterima`, `Ajukan komplain`, `Struk` dialog (`Cetak struk`, `Salin teks WA`, `Tutup struk`), pagination `Lebih baru`/`Lebih lama` | **WORKS** | Lengkap dengan timer reservasi 15 menit & tenggat komplain 24 jam. Perlu `aria-hidden="true"` pada ikon tombol dan tabular-nums konsisten. |
| Kasir & Operasional Toko (`shop.tsx`) | Buka toko, gabung kasir, buka/tutup shift laci, pesanan masuk (buat resi simulasi, verifikasi PIN 6 digit, setujui refund, cairkan escrow), dompet & tarik saldo + rekonsiliasi + ekspor CSV, manajemen tim kasir, tambah/edit produk & stok, notifikasi toko | **MISSING** | Panel **`Riwayat audit toko`** (`Muat riwayat audit`, filter kategori, pagination) belum ada di `apps/web/app/shop.tsx` (diuji di `tests/browser.mjs:341-343`). |
| Akun, Passkey, MFA & Layanan Daerah (`profile.tsx`, `regional.tsx`) | Daftar/login/recover/logout passkey, update profil, hubungkan & rotasi TOTP MFA, layanan daerah (form & aksi terima/tolak/batal/selesai), pengajuan peninjauan toko & foto katalog, grafik penjualan tunai 7 hari | **WORKS** | Lengkap secara fungsional; perlu `aria-hidden="true"` pada ikon dekoratif dan verifikasi full flow di browser nyata. |
| Panel Operator Daerah (`profile.tsx`) | Antrean peninjauan toko, mediasi sengketa (`Kembalikan dana pembeli`/`Teruskan dana ke penjual`), pantauan ekonomi UMKM per kecamatan, perpanjang izin OSS | **MISSING** | Bagian **`Status lingkungan & provider`** dan **`Audit lintas toko (Operator)`** (`Muat audit lintas toko`, filter, pagination) belum ada di `apps/web/app/profile.tsx` (diuji di `tests/browser.mjs:240-243`). |

## 3. Infrastruktur, Runtime, dan Dokumentasi

| Komponen | Status Baseline | Catatan Bukti |
| :--- | :---: | :--- |
| Worker (`apps/api/src/worker.ts`) | **BROKEN** | Masih hardcode `redis://redis:6379` alih-alih `redisConnectionUrl()` dari `packages/modules/config.ts`. |
| Next.js API Rewrite (`apps/web/next.config.mjs`) | **BROKEN** | Belum membaca `process.env.API_INTERNAL_URL` yang didokumentasikan di `.env.staging.example`. |
| Docker Compose & Image (`Dockerfile`, `compose.yaml`) | **UNVERIFIED** | Belum dibuild dan diuji pada siklus ini (akan diverifikasi di Fase 5 dengan `node scripts/docker.mjs` & `node scripts/docker-test.mjs`). |
| `.env.example` | **BROKEN** | Hanya memuat 2 baris; belum mendokumentasikan opsi konfigurasi lokal/sandbox secara jelas tanpa secret. |
| Dokumentasi (`README.md`, `docs/`) | **BROKEN** | Belum menyertakan screenshot aplikasi berjalan (`docs/screenshots/`), diagram arsitektur Mermaid, dan masih mengandung karakter em dash (`—`). |

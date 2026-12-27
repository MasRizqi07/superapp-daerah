> [Kembali ke README](../README.md) · [Feature Matrix](FEATURE_MATRIX.md) · [Arsitektur Sistem](ARCHITECTURE.md) · [Runbook Sandbox & Staging](STAGING_AND_SANDBOX_RUNBOOK.md)

# Implementation Plan Finishing & Overhaul PasarLoka

Dokumen ini memetakan seluruh temuan dari Fase 0 Discovery ke backlog terurut berdasarkan prioritas (`P0`, `P1`, `P2`) beserta bukti, solusi, acceptance criteria, dan risiko.

---

## Prioritas P0 (Blocker, Keamanan, Kontrak API, Alur Kritis Rusak)

### P0-1: Sinkronisasi `GET /api/v1/health` ke Migrasi `010` dan Status Provider
- **Masalah:** `GET /api/v1/health` masih mengecek `version='009'` secara statis dan tidak menyertakan objek `providers`, menyebabkan `tests/browser.mjs` dan `tests/prototype.mjs` gagal serta melanggar kontrak migrasi `010`.
- **Bukti:** `apps/api/src/main.ts:95-106`, output `pnpm e2e` (`AssertionError: '009' !== '010'`), `packages/modules/config.ts:3,99-116`.
- **Dampak:** Healthcheck Docker, E2E browser, dan prototipe lokal gagal; operator dan monitoring tidak bisa melihat status kesiapan provider/lingkungan.
- **Solusi:** Gunakan `LATEST_MIGRATION` dan `providerReadiness()` dari `packages/modules/config.ts` pada `GET /api/v1/health` dengan parameter query `$1`.
- **Acceptance Criteria:** `GET /api/v1/health` mengembalikan `200` dengan `{ status: "ok", migration: "010", worker: "inline"|"separate", providers: { env, payment, whatsapp, shipping, dokuWebhookReady, whatsappReady, shippingReady, publicReleaseReady: false } }`, atau `503` jika migrasi `010` belum diterapkan atau worker Redis tidak aktif.
- **Risiko:** Rendah.

### P0-2: Pasang Endpoint Webhook DOKU `POST /api/v1/webhooks/doku` (Fail-Closed & Raw Body HMAC)
- **Masalah:** Modul `processDokuWebhook` sudah teruji di `packages/modules/providers.ts`, tetapi route HTTP `POST /api/v1/webhooks/doku` belum dipasang di NestJS/Fastify.
- **Bukti:** `apps/api/src/main.ts` tidak memiliki `@Post("webhooks/doku")`; `tests/browser.mjs:37-40` mengharapkan HTTP `503`; `docs/STAGING_AND_SANDBOX_RUNBOOK.md:38-50` mensyaratkan verifikasi HMAC-SHA256 atas raw body bytes.
- **Dampak:** Integrasi webhook sandbox tidak bisa diuji via HTTP, dan panggilan ke endpoint menghasilkan `404` bukan fail-closed `503`.
- **Solusi:** Daftarkan custom JSON content-type parser di Fastify yang menyimpan raw string body (`req.rawBody`) sebelum parsing JSON, tambahkan `@Post("webhooks/doku")` dengan rate limiting (`120/menit`), dan petakan error `ProviderNotConfigured -> 503`, `WebhookUnauthorized -> 401`, `z.ZodError -> 422`, `Conflict -> 409`.
- **Acceptance Criteria:**
  - Tanpa `DOKU_CLIENT_ID`/`DOKU_SECRET_KEY`, `POST /api/v1/webhooks/doku` membalas `503`.
  - Dengan kredensial sandbox valid, request bertanda tangan HMAC valid memproses status transaksi secara idempoten (`200`/`201`), signature/timestamp salah membalas `401`, dan replay payload konflik / nominal salah membalas `409`.
- **Risiko:** Sedang (kesalahan parser JSON dapat merusak request endpoint lain jika tidak mengembalikan objek hasil `JSON.parse` dengan aman). Dimintigasi dengan parser standar yang hanya menambahkan `rawBody` dan menguji seluruh suite HTTP + E2E.

### P0-3: Pasang Endpoint `GET /api/v1/audit` dengan Otorisasi Per-Resource
- **Masalah:** `listAuditLogs` dan `auditQuery` sudah diimplementasikan dan diuji unit di `packages/modules/audit.ts`, namun endpoint HTTP belum tersedia.
- **Bukti:** `apps/api/src/main.ts` belum memiliki `@Get("audit")`; `README.md:52` dan `tests/browser.mjs:241-243,341-343` membutuhkan endpoint ini.
- **Dampak:** Pemilik toko dan operator tidak dapat memuat riwayat audit dari antarmuka web maupun API.
- **Solusi:** Tambahkan `@Get("audit")` dengan `Cache-Control: private, no-store`, validasi sesi `identity(cookie)`, validasi query via `auditQuery.safeParse` (`422` jika tidak valid), rate limit `60/menit`, dan pemetaan penolakan akses (`Conflict` dari `listAuditLogs`) ke HTTP `403`.
- **Acceptance Criteria:**
  - Tamu/pembeli menerima `403`.
  - Pemilik toko dapat membaca `scope=store` milik tokonya saja, dan ditolak `403` saat meminta `scope=all`.
  - Operator dapat membaca `scope=all` dengan filter `prefix` dan cursor `before`.
- **Risiko:** Rendah.

### P0-4: Sambungkan Kontrak Konfigurasi Runtime (`config.ts`) di API, Worker, dan Next.js
- **Masalah:** `apps/api/src/main.ts`, `apps/api/src/worker.ts`, dan `apps/web/next.config.mjs` masih hardcode beberapa nilai lokal (`redis://redis:6379`, bind host/port, cookie tanpa `Secure` saat HTTPS, tanpa `API_INTERNAL_URL`, tanpa HSTS saat HTTPS).
- **Bukti:** `apps/api/src/main.ts:62-64,209-216,232-238,370-377`, `apps/api/src/worker.ts:6-9`, `apps/web/next.config.mjs:6-9`, `packages/modules/config.ts`.
- **Dampak:** Konfigurasi sandbox/staging yang terdokumentasi di `.env.staging.example` dan `docs/STAGING_AND_SANDBOX_RUNBOOK.md` tidak berfungsi sebagaimana mestinya saat dijalankan dengan env kustom/HTTPS.
- **Solusi:** Gunakan helper `redisConnectionUrl()`, `apiBindHost()`, `apiBindPort()`, `cookieSecureFlag()`, dan `providerReadiness()` di `main.ts` dan `worker.ts`; tambahkan header `Strict-Transport-Security` saat `cookieSecureFlag()` aktif; kirim `providers: providerReadiness()` pada `POST /api/v1/session` untuk operator; gunakan `process.env.API_INTERNAL_URL` di `apps/web/next.config.mjs`.
- **Acceptance Criteria:** Mode lokal tetap bind `127.0.0.1:4210` tanpa `Secure` cookie; Docker Compose tetap memakai `redis://redis:6379` & `http://api:4210`; saat `APP_ORIGIN=https://...`, cookie menyertakan `Secure` dan respons menyertakan HSTS.
- **Risiko:** Rendah.

### P0-5: Lengkapi UI Status Provider & Audit Log di Panel Operator (`profile.tsx`) dan Toko (`shop.tsx`)
- **Masalah:** Panel operator belum menampilkan `"Status lingkungan & provider"` dan `"Audit lintas toko (Operator)"`; panel kasir/pemilik toko belum menampilkan `"Riwayat audit toko"`.
- **Bukti:** `tests/browser.mjs:240-243,341-343`; `apps/web/app/types.ts` belum memiliki tipe `AuditEntry` & `ProviderStatus`.
- **Dampak:** E2E gagal pada fase verifikasi operator & pemilik toko; audit trail yang sudah dicatat di DB tidak terlihat di UI.
- **Solusi:**
  - Tambahkan tipe `AuditEntry`, `ProviderStatus`, dan helper label tindakan audit (`AUDIT_ACTION_LABELS`) di `apps/web/app/types.ts` (termasuk `review.decide -> "Keputusan peninjauan toko"`, `order.ship -> "Resi pengiriman dibuat"`, dan seluruh 20+ jenis aksi audit).
  - Buat komponen panel audit yang reusable dan rapi (`apps/web/app/audit-panel.tsx`) dengan filter kategori, tombol muat/muat ulang, pagination (`Berikutnya`/`Sebelumnya`), serta state eksplisit **loading**, **empty**, dan **error** (Anti-Slop R-27).
  - Pasang `"Status lingkungan & provider"` dan `"Audit lintas toko (Operator)"` di `apps/web/app/profile.tsx`, serta `"Riwayat audit toko"` di `apps/web/app/shop.tsx`.
- **Acceptance Criteria:** Seluruh alur `tests/browser.mjs` lolos termasuk pemuatan audit operator dan audit toko tanpa error console; semua state loading/empty/error terverifikasi dan desain mengikuti token `design_system.md`.
- **Risiko:** Rendah.

---

## Prioritas P1 (UX, Responsif, Aksesibilitas WCAG 2.1 AA, Anti-Slop, DevOps, Dokumentasi)

### P1-1: Perbaikan Target Sentuh, Aksesibilitas, dan Semantik HTML/CSS
- **Masalah:**
  1. `.quick-cash button` (`min-height: 34px`) dan `.checkout-opts label` (`min-height: 42px`) melanggar minimum tap target `44px` (`design_system.md`, Anti-Slop R-03).
  2. Tidak ada `@media (prefers-reduced-motion: reduce)` di `style.css` (R-39).
  3. Tidak ada skip-link ke konten utama dan `aria-label` pada `<nav>` (R-32, R-39).
  4. Ikon Lucide dekoratif di `page.tsx`, `profile.tsx`, `shop.tsx`, `orders-view.tsx`, `receipt.tsx` belum memiliki `aria-hidden="true"` (R-39).
  5. Saat Mode Lite aktif di tab Pasar atau saat berada di tab Kasir, tidak ada elemen `<h1>` pada halaman (R-39).
  6. Angka harga/total belum seragam memakai `font-variant-numeric: tabular-nums`.
- **Bukti:** `apps/web/app/style.css:728,749`, `apps/web/app/page.tsx:314-447`, `apps/web/app/shop.tsx:375-425`.
- **Dampak:** Risiko tap meleset di layar sentuh, navigasi pembaca layar kurang jelas, serta pelanggaran struktur heading di Mode Lite dan Kasir.
- **Solusi:** Perbarui `style.css` (`min-height: 44px`, `prefers-reduced-motion`, `.skip-link`, `tabular-nums`), tambahkan `aria-hidden="true"` pada ikon dekoratif, tambahkan `<nav aria-label="Navigasi utama">`, skip link ke `#konten-utama`, dan pastikan setiap tampilan (`Pasar` normal/Lite, `Pesanan`, `Kasir`, `Akun`) memiliki tepat satu `<h1>` tanpa merusak tata letak atau hierarki visual `Design.md`.
- **Acceptance Criteria:** Zero horizontal overflow di 320, 360, 375, 430, 480, 768, 1024, 1440 px; seluruh tombol/kontrol `>= 44px`; kontras teks `>= 4.5:1` dan border `>= 3:1`; navigasi keyboard (`Tab`, `Enter`, `Space`, `Escape`) berjalan penuh.
- **Risiko:** Sedang pada selector test E2E (pastikan semua heading & button tetap cocok dengan `tests/browser.mjs`, `tests/responsive.mjs`, `tests/prototype.mjs`).

### P1-2: Copywriting & Kebersihan Teks (Anti-Slop R-02, R-15, R-16)
- **Masalah:** Teks CTA hero `"Jelajahi pasar"` terlalu generik (R-15: hindari "Explore/Jelajahi"), serta `scripts/preflight.mjs`, `README.md`, dan `docs/STAGING_AND_SANDBOX_RUNBOOK.md` masih memakai karakter em dash yang dilarang R-02.
- **Bukti:** `apps/web/app/page.tsx:419`, `scripts/preflight.mjs:154`, `README.md:1`, `docs/STAGING_AND_SANDBOX_RUNBOOK.md:1,34`.
- **Dampak:** Inkonsistensi copy dan pelanggaran aturan Anti-Slop R-02 / R-15.
- **Solusi:** Ganti CTA hero menjadi spesifik konteks produk (`"Lihat produk hari ini"`), hilangkan seluruh em dash di dokumentasi dan output skrip yang dikelola proyek, pastikan zero buzzword dan zero klaim tanpa bukti.
- **Acceptance Criteria:** Pencarian karakter em dash di `apps/`, `packages/`, `scripts/`, `README.md`, dan `docs/` menghasilkan 0 kecocokan.
- **Risiko:** Rendah (sudah dipastikan tidak ada test yang bergantung pada teks `"Jelajahi pasar"` atau karakter em dash).

### P1-3: QA End-to-End Menyeluruh & Test Otomatis Tambahan
- **Masalah:** Belum ada uji otomatis HTTP langsung untuk `GET /api/v1/audit` (akses tanpa login, akses role salah, owner vs operator) dan `POST /api/v1/webhooks/doku` (503 fail-closed, 401 signature salah, 200 idempotent, 409 mismatch) serta verifikasi lebar `360px` dan double-submit/refresh/back di browser nyata.
- **Bukti:** `tests/browser.mjs` hanya menguji `503` pada webhook; `tests/responsive.mjs` belum mencakup `360px`.
- **Solusi:** Tambahkan test otomatis untuk HTTP RBAC `/api/v1/audit`, webhook DOKU HTTP flow, lebar `360px` di `tests/responsive.mjs`, dan jalankan audit penuh browser nyata terhadap setiap baris `FEATURE_MATRIX.md` (normal path, invalid input, unauthenticated/wrong role, double submit, refresh, back).
- **Acceptance Criteria:** `pnpm test`, `pnpm restore:test`, `pnpm e2e`, `pnpm e2e:responsive`, `pnpm bench`, dan `tests/prototype.mjs` semuanya hijau tanpa console error/pageerror.
- **Risiko:** Rendah.

### P1-4: DevOps, Docker, Audit Dependency, Secret Scan, dan `.env.example`
- **Masalah:** `.env.example` terlalu minimal; Docker image & compose stack belum diverifikasi setelah perubahan `010`; audit dependency dan secret scan belum dicatat sebagai bukti.
- **Bukti:** `.env.example` (2 baris); belum ada bukti `node scripts/docker.mjs` & `node scripts/docker-test.mjs` pada state terbaru.
- **Solusi:** Lengkapi `.env.example` (tanpa secret nyata), jalankan `pnpm audit`, pindai pola secret di seluruh file terlacak git, verifikasi CI workflow `.github/workflows/ci.yml`, bangun & jalankan stack Docker (`node scripts/docker.mjs`, cek `/api/v1/health`, jalankan `node scripts/docker-test.mjs`).
- **Acceptance Criteria:** Docker build & `docker-test.mjs` hijau, healthcheck `200` dengan `migration: "010"` dan `worker: "separate"`, 0 secret bocor di git, hasil audit dependency tercatat jelas.
- **Risiko:** Rendah.

### P1-5: Dokumentasi Akhir & Screenshot Aplikasi Berjalan
- **Masalah:** `README.md` belum memiliki screenshot aktual, diagram arsitektur Mermaid, dan panduan terstruktur sesuai kondisi nyata; seluruh Markdown perlu dibersihkan dari link rusak/info usang/em dash.
- **Bukti:** Tidak ada folder `docs/screenshots/`; `README.md` belum memuat Mermaid diagram.
- **Solusi:** Ambil screenshot desktop (`1440px`) dan mobile (`375px`) dari aplikasi yang benar-benar berjalan dengan data demo di `docs/screenshots/`, perbarui `README.md` dan rapikan semua `.md`, lalu verifikasi panduan setup pada kondisi bersih (clean clone/workdir).
- **Acceptance Criteria:** Semua gambar dan link relatif valid; langkah setup/test di `README.md` terbukti jalan tanpa modifikasi.
- **Risiko:** Rendah.

---

## Prioritas P2 (Penyempurnaan Tambahan dari INPUT)

- Tidak ada fitur baru di luar ruang lingkup `INPUT` ("Tidak ada"). Seluruh penyempurnaan terfokus pada finishing migrasi `010`, audit UI, aksesibilitas, QA, DevOps, dan dokumentasi.

---

## Usulan (Di Luar Scope INPUT, Tidak Dikerjakan)

1. **Integrasi kredensial DOKU Sandbox & WhatsApp Cloud API live:** Memerlukan akun sandbox, secret manager, dan verifikasi kontrak PJP resmi.
2. **Kurir API dinamis & kalkulasi berat/jarak real-time:** Memerlukan akun agregator logistik dan endpoint webhook kurir.
3. **Deployment staging publik dengan domain HTTPS & pengujian passkey perangkat fisik:** Memerlukan infrastruktur cloud, TLS, dan domain staging.
4. **Mode gelap (dark theme) opsional:** Saat ini `Design.md` secara eksplisit mengunci tema terang menyerupai kertas struk untuk pilot lapangan dan kasir.

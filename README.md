# PasarLoka — pilot lokal UMKM daerah

PasarLoka dan Banyuwangi adalah nama dan wilayah contoh. Pakai data fiktif. Server dibatasi ke loopback, akun tamu terikat cookie 7 hari. Pendaftaran passkey opsional memungkinkan masuk kembali secara aman berbasis WebAuthn. Siapa pun yang memakai profil browser yang sama bisa membuka sesi itu. Tidak ada uang nyata yang dipindahkan.

## Pilot Docker Desktop

Dari root proyek, gunakan Node 24.20.0 dan Docker Desktop dengan Linux containers.

```powershell
fnm use 24.20.0
node scripts/docker.mjs
docker compose ps
Invoke-RestMethod http://localhost:3211/api/v1/health
```

Buka http://localhost:3211 menggunakan nama host ini untuk passkey. Hanya port web yang dipublikasikan ke loopback. Docker memakai PostgreSQL 17 di volume `pasarloka_data` yang terpisah dari PostgreSQL Windows. File lokal `docker-admin` dan `docker-password` dalam `.local` dibuat sekali. Pertahankan keduanya bersama volume dan jangan masukkan ke version control. Untuk berhenti tanpa membuang data gunakan `docker compose stop`. Jalankan `node scripts/docker.mjs` kembali setelah kode berubah.

Migrasi `001`–`006` berjalan sebelum API dan worker. Outbox, inventaris, jurnal _double-entry_, _shift_ kasir, pencairan saldo, dan _immutable audit log_ tetap di PostgreSQL. Worker memproses notifikasi outbox, kedaluwarsa reservasi 15 menit, pencairan otomatis _escrow_ setelah 24 jam tanpa komplain (`DELIVERED` → `SETTLED`), serta pembersihan sesi/challenge kedaluwarsa setiap lima detik. Redis menyimpan tanda aktif worker dengan TTL 45 detik. Health check memeriksa versi migrasi (`006`) dan tanda aktif worker.

Setelah build Docker berhasil, jalankan `node scripts/docker-test.mjs` untuk menguji image lokal di stack terpisah dengan port 3212 kosong. Skrip membuat proyek Compose acak, menjalankan pengujian Chrome E2E lengkap dengan autentikator WebAuthn virtual, lalu menghentikan dan membuang volume uji miliknya. Jangan menjalankan `compose.test.yaml` langsung pada proyek utama.

## Fitur Utama Superapp Daerah

- **Pasar & Logistik Kurir Lokal**: Mendukung pencarian produk/toko/kecamatan, harga grosir bertingkat, label **Pre-Order** (`PO 1–30 hari`), Mode Lite hemat kuota, serta pilihan **Ambil di toko (Gratis)** atau **Kurir Lokal Daerah** (tarif otomatis sekecamatan Rp8.000 / antarkecamatan Rp14.000) dengan simulasi pembayaran **QRIS Dinamis** atau **Virtual Account Daerah**.
- **Struk Digital & PIN Serah Terima**: Setiap pesanan memiliki dialog **Struk** siap cetak (_thermal_ / browser print) dan salin teks ringkasan WhatsApp. Pesanan online berstatus `PAID` menghasilkan **6 digit PIN Serah Terima** bagi pembeli untuk diverifikasi oleh pemilik/kasir toko saat barang diserahkan.
- **Operasional Kasir (POS) & Rekonsiliasi Shift**: Pemilik maupun staf kasir dapat membuka/menutup **Shift Laci Kasir** (modal kas awal vs uang fisik akhir shift untuk menghitung selisih otomatis), mencatat penjualan tunai dengan tombol nominal cepat, serta memverifikasi PIN pesanan online masuk.
- **Manajemen Katalog, Escrow 24 Jam & Pembukuan CSV**: Pemilik toko dapat mengedit produk, mengatur hari Pre-Order, mengarsipkan/mengaktifkan SKU, memantau **Dana Tertahan (Escrow)** yang otomatis cair ke **Saldo Siap Cair (`SETTLED`)** setelah 24 jam diterima tanpa komplain, menarik saldo simulasi ke rekening toko, serta mengunduh jurnal _double-entry_ dalam format `.CSV` (`/api/v1/merchant/ledger.csv`).
- **Akun Passkey & Panel Operator Daerah**: Menu **Akun** menyediakan pendaftaran/login passkey WebAuthn, unggah foto katalog WebP, pengajuan peninjauan toko beserta lampiran privat, grafik omzet tunai 7 hari WIB, serta panel khusus **Operator Pembina UMKM** untuk meninjau pengajuan toko, menengahi sengketa (`DISPUTED` → refund pembeli atau cair ke penjual), memantau GMV per kecamatan, dan memperpanjang masa izin OSS toko.

## Katalog dan riwayat

Pilih **Stok tersedia** atau urutkan harga eceran. Harga grosir berlaku sesuai jumlah di keranjang. Jika penyimpanan draf gagal, katalog tetap bisa dimuat selama terhubung. Kalau respons checkout terputus, periksa **Pesanan** dan coba ulang dengan data yang sama pada akun dan browser yang sama. Kunci percobaan ulang memakai sidik data permintaan tanpa menyimpan alamat atau tujuan pencairan sebagai nama kunci baru.

Riwayat pembeli menampilkan 10 transaksi per halaman. Filter status diterapkan sebelum paginasi. `GET /api/v1/orders` tetap mengembalikan array hingga 50 transaksi secara default. Parameter opsional adalah `view` (`all`, `active`, `disputes`, `completed`), `limit` (1–50), dan `before` (UUID pesanan terakhir di halaman sebelumnya). Server memeriksa tenggat 24 jam saat menerima komplain. PIN tampil di pesanan lunas sampai serah terima dan tidak disertakan dalam struk.

Antrean kasir memuat maksimal 25 pesanan lunas, dimulai dari yang paling lama. Form penutupan laci menyertakan `shiftId` agar pengiriman ulang tidak menutup shift berikutnya. Klien lama tanpa `shiftId` tetap menutup shift aktif.

## Pemberian Peran Operator

Operator lokal memeriksa UUID akun yang sudah memiliki passkey di menu **Akun**, lalu menjalankan:

- Docker: `docker compose exec api node scripts/operator.mjs ID_AKUN grant` (gunakan `revoke` untuk mencabut).
- Windows lokal: `node --env-file=.env scripts/operator.mjs ID_AKUN grant`.

Operator tidak dapat meninjau pengajuan, memperpanjang izin, atau memutus sengketa pada tokonya sendiri (_separation of duties_).

## Menjalankan pada Windows Lokal

Pakai PowerShell 7, fnm dengan Node 24.20.0, pnpm 12.8.1, Chrome dan PostgreSQL 18 di Program Files. Jalankan dari direktori proyek.

```powershell
fnm use 24.20.0
pnpm install --frozen-lockfile
pwsh -NoProfile -File scripts/local.ps1
pnpm db
pnpm build
pnpm preview
```

Buka http://localhost:3210 untuk passkey. API berjalan di `127.0.0.1:4210`. Hentikan klaster PostgreSQL khusus proyek jika tidak dipakai lagi:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_ctl.exe" stop -D .local/data -m fast
```

## Verifikasi Lengkap

Jalankan ketika port 3210 dan 4210 kosong:

```powershell
pnpm format
pnpm lint
pnpm check
pnpm test
pnpm build
pnpm e2e
pnpm bench
pnpm restore:test
```

Untuk regresi lintas browser, siapkan Chrome dan binary uji Playwright (`pnpm exec playwright install firefox webkit` sekali per versi), lalu jalankan `pnpm e2e:responsive` setelah build. Pengujian menggunakan database sementara dan mengukur lebar 320, 375, 430, 480, 768, 1024, dan 1440 piksel. Uji Chrome utama tetap diperlukan untuk draf offline dan passkey virtual.

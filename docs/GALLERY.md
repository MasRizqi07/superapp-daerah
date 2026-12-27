> [Kembali ke README](../README.md) · [Arsitektur Sistem](ARCHITECTURE.md) · [Feature Matrix](FEATURE_MATRIX.md) · [Desain & Token](../Design.md)

# Galeri Tampilan Aplikasi PasarLoka

Seluruh tangkapan layar di halaman ini diambil langsung dari aplikasi PasarLoka yang berjalan pada stack Docker Compose lokal (migrasi `010`) dengan data demo fiktif tanpa informasi pribadi. Desain mengikuti [Design.md](../Design.md) dan [design_system.md](../design_system.md) (tema terang kertas struk `#fcfbf7`, hijau daun `#13583e`, aksen fokus terakota `#993e19`, tipografi Georgia + Arial, kontras WCAG 2.1 AA terukur `>= 4.5:1`).

---

## 1. Pengalaman Pembeli (Pasar, Mode Lite, Keranjang & Struk)

### Pasar Utama (Desktop `1440 px`)
Hero lanskap Blambangan, bilah pencarian, filter kategori, ketersediaan stok, filter pre-order, pengurutan harga, dan grid katalog 4 kolom dengan ilustrasi kemasan produk UMKM.

![Pasar Utama Desktop 1440px](screenshots/pasar-desktop.png)

### Pasar Utama & Mode Lite Hemat Kuota (Mobile `375 px`)
Perbandingan tampilan mobile standar dengan **Mode Lite** yang menyembunyikan ilustrasi/foto untuk menghemat kuota di area koneksi lambat sambil mempertahankan nama produk, asal toko/kecamatan, stok, harga satuan/grosir, dan kontrol keranjang `>= 44 px`.

| Pasar Mobile (`375 px`) | Mode Lite Mobile (`375 px`) |
| :---: | :---: |
| ![Pasar Mobile 375px](screenshots/pasar-mobile.png) | ![Mode Lite Mobile 375px](screenshots/pasar-lite-mobile.png) |

### Keranjang Multi-Toko & Kurir Lokal (`1440 px`)
Dialog checkout dengan pemilihan pengiriman **Ambil di toko (Gratis)** atau **Kurir Lokal Daerah** (tarif otomatis sekecamatan Rp8.000 / antarkecamatan Rp14.000), pilihan metode **QRIS Dinamis UMKM** atau **Virtual Account Daerah**, catatan pesanan, dan ring fokus terakota untuk navigasi keyboard.

![Dialog Keranjang dan Kurir Lokal](screenshots/keranjang-kurir-desktop.png)

### Pesanan, PIN Serah Terima 6 Digit & Simulasi DOKU/WhatsApp (`1440 px`)
Riwayat transaksi berbasis Waktu Indonesia Barat (WIB) menampilkan filter status, panel **Simulasi DOKU dan WhatsApp**, serta kotak **PIN Serah Terima** 6 digit yang hanya tampil sampai serah terima selesai.

![Pesanan dan PIN Serah Terima](screenshots/pesanan-desktop.png)

### Dialog Struk Digital Siap Cetak (`1440 px`)
Struk berformat thermal/browser print dengan rincian barang, subtotal, ongkir kurir lokal, total, tombol **Cetak struk**, dan **Salin teks WA** (tanpa menyertakan PIN demi keamanan).

![Dialog Struk Digital](screenshots/struk-desktop.png)

---

## 2. Operasional Toko UMKM (Kasir POS, Escrow & Audit Toko)

### Dashboard Kasir & Pemilik Toko (`1440 px`)
Menampilkan ringkasan tunai harian, dana tertahan escrow, saldo siap cair, **Shift laci kasir**, antrean **Pesanan online masuk** lengkap dengan pembuatan resi simulasi (`LOCAL`/`NATIONAL`/`CARGO`) dan kolom verifikasi PIN 6 digit, **Dompet escrow & pembukuan CSV** (`Rekonsiliasi lokal · 0 selisih`), serta **Riwayat audit toko** dengan filter kategori.

![Dashboard Kasir dan Pemilik Toko Desktop](screenshots/kasir-owner-desktop.png)

### Operasional Kasir pada Layar Ponsel (`375 px`)
Tata letak responsif kasir tanpa horizontal overflow dengan tombol aksi dan kolom PIN ramah layar sentuh (`>= 44 px`).

![Kasir Mobile 375px](screenshots/kasir-mobile.png)

---

## 3. Akun Passkey, MFA, Layanan Daerah & Panel Operator

### Akun Passkey WebAuthn, Layanan Daerah & Grafik Penjualan 7 Hari (`1440 px`)
Halaman Akun bagi pemilik toko terverifikasi: manajemen passkey dan **Verifikasi dua langkah (TOTP)**, **Layanan daerah** (menerima/menolak permintaan Jastip, hasil panen, kargo, BUMDes, atau PJP), status peninjauan internal toko (**Disetujui**), unggah foto katalog WebP, serta grafik penjualan tunai 7 hari WIB.

![Akun Passkey MFA dan Layanan Daerah](screenshots/akun-mfa-desktop.png)

### Panel Operator Pembina UMKM Daerah (`1440 px`)
Konsol khusus peran Operator dengan *separation of duties*: antrean peninjauan toko, **Mediasi sengketa pesanan** (kembalikan dana pembeli atau teruskan ke penjual), **Pantauan ekonomi UMKM per kecamatan** (toko, SKU aktif, jumlah transaksi, GMV), perpanjangan izin OSS, **Status lingkungan & provider**, serta **Audit lintas toko (Operator)**.

![Panel Operator Pembina UMKM](screenshots/operator-desktop.png)

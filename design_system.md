# Sistem desain PasarLoka

Nilai acuan ada di [style.css](apps/web/app/style.css). Bila warna utama berubah, periksa juga warna tema dan latar di [manifest PWA](apps/web/public/manifest.webmanifest).

| Token CSS | Warna | Pemakaian |
| --- | --- | --- |
| --leaf | #13583e | Tombol utama, kategori terpilih dan harga grosir |
| --leaf-deep | #0a3828 | Tombol utama saat ditunjuk |
| --ink | #153e31 | Judul, isi dan angka |
| --muted | #465e52 | Keterangan dan label |
| --paper | #fcfbf7 | Latar halaman |
| --surface | #ffffff | Produk, formulir dan struk |
| --sage | #e4efe5 | Pilihan sekunder dan tombol pengurang |
| --edge | #63796b | Tepi kontrol pada bidang terang |
| --clay | #993e19 | Fokus, penanda lokasi dan merek |
| --grain | #f7e8ca | Latar lanskap, durasi dan pemberitahuan |
| --earth | #723715 | Teks durasi dan peringatan di atas gabah |

## Komponen

Gunakan putih di atas hijau daun. Pakai tinta untuk teks pada gading, putih dan hijau muda. Tepi kontrol harus terlihat tanpa bayangan. Tampilkan pilihan aktif dengan garis bawah atau tanda centang selain perubahan warna. Warna ilustrasi dan foto tidak menambah warna aksi.

Pertahankan lebar isi 92% hingga 1160 px. Jarak 4–8 px menyatukan ikon dan label, 10–16 px memisahkan kontrol, 24–36 px memisahkan kelompok kerja. Sudut 12 px menandai kontrol, 17 px membingkai produk dan 24 px membingkai lanskap. Gunakan kartu hanya untuk barang yang dibandingkan. Di struk dan daftar pesanan, gunakan baris.

Bidang sentuh minimum 44 × 44 px. Fokus memakai garis terakota 3 px dengan jarak 2 px. Nama produk panjang boleh turun baris. Harga dan tombol jumlah boleh bertumpuk di layar kecil. Ikon jam menguatkan durasi, keranjang menunjukkan jumlah, dan kaca pembesar menandai pencarian. Ikon yang mengulang teks tidak perlu dibaca pembaca layar.

## Pemeriksaan

Jalankan `pnpm build`, `pnpm e2e` dan `pnpm e2e:responsive` berurutan. Periksa katalog kosong, koneksi gagal, pemuatan, pilihan stok, pre-order, reset, Lite, keranjang dan struk. Uji Tab, Enter, Space, Escape dan perbesaran teks. Ukur kontras teks biasa minimal 4,5 banding 1 dan tepi kontrol minimal 3 banding 1.

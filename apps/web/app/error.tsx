"use client";

export default function MarketError({ reset }: { reset: () => void }) {
  return (
    <main className="wrap">
      <section className="empty-market" role="alert">
        <h1>Halaman tidak bisa ditampilkan</h1>
        <p>
          Jika tadi mengirim transaksi, periksa Pesanan sebelum mencoba lagi.
        </p>
        <button className="primary" onClick={reset}>
          Buka kembali
        </button>
      </section>
    </main>
  );
}

"use client";
import { useState, type ReactNode } from "react";
import {
  Search,
  Clock,
  ArrowUpDown,
  PackageCheck,
  ShoppingBasket,
  Store,
} from "lucide-react";
import { Pack } from "./art";
import { amount, unitPrice, type Product } from "./types";

export function Catalog({
  products,
  pos,
  ready,
  lite,
  cart,
  counter,
}: {
  products: Product[];
  pos: boolean;
  ready: boolean;
  lite: boolean;
  cart: Record<string, number>;
  counter: (product: Product) => ReactNode;
}) {
  const [query, setQuery] = useState(""),
    [sort, setSort] = useState("default"),
    [availableOnly, setAvailableOnly] = useState(false),
    [category, setCategory] = useState("Semua");
  function resetFilters() {
    setCategory("Semua");
    setQuery("");
    setSort("default");
    setAvailableOnly(false);
  }
  const search = query.toLowerCase().trim();
  const shown = products.filter(
    (p) =>
      (!availableOnly || p.available > 0) &&
      (category === "Semua" || p.category === category) &&
      [p.name, p.store, p.district].join(" ").toLowerCase().includes(search),
  );
  if (sort !== "default") {
    const direction = sort === "asc" ? 1 : -1;
    shown.sort(
      (a, b) => direction * (Number(a.price) - Number(b.price)) || a.id - b.id,
    );
  }

  return (
    <section id="katalog" aria-labelledby="catalog-title">
      <div className="row toolbar">
        <h2 id="catalog-title">{pos ? "Kasir toko" : "Pasar pilihan"}</h2>
        <label>
          <Search />
          <input
            type="search"
            placeholder="Cari produk, toko, kecamatan"
            aria-label="Cari produk"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      <div className="filter-bar">
        <div className="chips">
          {["Semua", "Hasil bumi", "Camilan", "Minuman"].map((c) => (
            <button
              key={c}
              aria-pressed={c === category}
              onClick={() => setCategory(c)}
            >
              {c}
            </button>
          ))}
        </div>
        <div className="filter-controls">
          <button
            className="stock-filter"
            aria-pressed={availableOnly}
            onClick={() => setAvailableOnly(!availableOnly)}
          >
            <PackageCheck />
            Stok tersedia
          </button>
          <label>
            <ArrowUpDown />
            <select
              aria-label="Urutkan produk"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="default">Urutan awal</option>
              <option value="asc">Harga terendah</option>
              <option value="desc">Harga tertinggi</option>
            </select>
          </label>
        </div>
      </div>
      {ready &&
        (search ||
          category !== "Semua" ||
          availableOnly ||
          sort !== "default") && (
          <div className="row filter-summary">
            <small role="status">{shown.length} produk ditemukan</small>
            <button onClick={resetFilters}>Reset filter</button>
          </div>
        )}
      <div className="grid" aria-busy={!ready}>
        {!ready &&
          Array.from({ length: 4 }, (_, i) => (
            <div className="skeleton" key={i} aria-hidden="true" />
          ))}
        {shown.map((p) => (
          <article key={p.id} className="product">
            {!lite &&
              (p.photo ? (
                <img
                  className="pack"
                  loading="lazy"
                  width="840"
                  height="585"
                  decoding="async"
                  src={"/api/v1/photos/" + p.photo}
                  alt={p.name}
                />
              ) : p.id <= 8 ? (
                <Pack id={p.id} />
              ) : (
                <div className="newproduct">
                  <Store size={52} />
                </div>
              ))}
            <div className="info">
              <div className="row wrap-row">
                <small>
                  {p.store} · {p.district}
                </small>
                {(p.preorder_days ?? 0) > 0 && (
                  <span className="po-badge">
                    <Clock size={12} /> PO {p.preorder_days} hari
                  </span>
                )}
              </div>
              <h3>{p.name}</h3>
              {p.license_deadline && (
                <small>
                  Dalam Proses Legalisasi
                  <br />
                </small>
              )}
              <small className="unit">
                {p.unit} · {p.available ? "Stok " + p.available : "Stok habis"}
              </small>
              <div className="row">
                <strong>{amount(unitPrice(p, cart[p.id] || 1))}</strong>
                {counter(p)}
              </div>
              {p.bulk_min && p.bulk_price && (
                <small className="bulk">
                  {cart[p.id] >= p.bulk_min
                    ? "Harga grosir aktif"
                    : "Grosir " + p.bulk_min + "+ · " + amount(p.bulk_price)}
                </small>
              )}
            </div>
          </article>
        ))}
      </div>
      {ready && !shown.length && (
        <div className="empty-market">
          <ShoppingBasket aria-hidden="true" />
          <h3>
            {products.length
              ? "Tidak ada produk yang cocok"
              : "Katalog belum tersedia"}
          </h3>
          {products.length ? (
            <>
              <p>Coba kata kunci lain atau tampilkan semua produk.</p>
              <button className="primary" onClick={resetFilters}>
                Tampilkan semua
              </button>
            </>
          ) : (
            <p>
              {pos
                ? "Produk toko akan muncul di sini."
                : "Periksa kembali koneksi atau muat ulang katalog."}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

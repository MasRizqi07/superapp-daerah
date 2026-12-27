"use client";
import { useEffect, useState, type ReactNode } from "react";
import { request } from "./api";
import {
  Search,
  Clock,
  PackageCheck,
  ShoppingBasket,
  Store,
} from "lucide-react";
import { Pack } from "./art";
import { amount, unitPrice, type Product } from "./types";

const pageSize = 24;
type SearchPage = { items: Product[]; next: number | null };

function useCatalogPage(params: string, enabled: boolean, products: Product[]) {
  const [result, setResult] = useState<{
    params: string;
    page: SearchPage | null;
    source: Product[];
  }>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const page = await request<SearchPage>(
          "catalog/search?" + params,
          undefined,
          undefined,
          controller.signal,
        );
        if (!controller.signal.aborted)
          setResult({ params, page, source: products });
      } catch {
        if (!controller.signal.aborted)
          setResult({ params, page: null, source: products });
      }
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [enabled, params, products]);
  return enabled && result?.params === params && result.source === products
    ? result.page
    : undefined;
}

export function Catalog({
  online,
  products,
  pos,
  ready,
  lite,
  cart,
  counter,
}: {
  online: boolean;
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
    [timing, setTiming] = useState("all"),
    [category, setCategory] = useState("Semua");
  const [history, setHistory] = useState<number[]>([]);
  function resetFilters() {
    setHistory([]);
    setCategory("Semua");
    setQuery("");
    setSort("default");
    setAvailableOnly(false);
    setTiming("all");
  }
  const search = query.toLowerCase().trim();
  const params = new URLSearchParams({
    q: search,
    sort,
    category,
    timing,
    stock: availableOnly ? "1" : "0",
    limit: String(pageSize),
  });
  const after = history.at(-1);
  if (after) params.set("after", String(after));
  const remote = online && !pos && products.length > pageSize;
  const page = useCatalogPage(params.toString(), remote, products);
  const loading = !ready || (remote && page === undefined);
  const local =
    page || loading
      ? []
      : products.filter(
          (p) =>
            (!availableOnly || p.available > 0) &&
            (timing === "all" ||
              (timing === "preorder") === (p.preorder_days ?? 0) > 0) &&
            (category === "Semua" || p.category === category) &&
            [p.name, p.store, p.district]
              .join(" ")
              .toLowerCase()
              .includes(search),
        );
  if (sort !== "default") {
    const direction = sort === "asc" ? 1 : -1;
    local.sort(
      (a, b) => direction * (Number(a.price) - Number(b.price)) || a.id - b.id,
    );
  }

  const offset = history.length * pageSize;
  const shown = page?.items ?? local.slice(offset, offset + pageSize);
  const next = page
    ? page.next
    : local.length > offset + pageSize
      ? shown.at(-1)?.id
      : null;

  return (
    <section id="katalog" aria-labelledby="catalog-title">
      <div className="row toolbar">
        <h2 id="catalog-title" tabIndex={-1}>
          {pos ? "Kasir toko" : "Pasar pilihan"}
        </h2>
        <label>
          <Search aria-hidden="true" />
          Cari produk
          <input
            type="search"
            maxLength={120}
            placeholder="Nama, toko, atau kecamatan"
            value={query}
            onChange={(e) => {
              setHistory([]);
              setQuery(e.target.value);
            }}
          />
        </label>
      </div>
      <div className="filter-bar" onChangeCapture={() => setHistory([])}>
        <div className="chips">
          {["Semua", "Hasil bumi", "Camilan", "Minuman"].map((c) => (
            <button
              type="button"
              key={c}
              aria-pressed={c === category}
              onClick={() => {
                setHistory([]);
                setCategory(c);
              }}
            >
              {c}
            </button>
          ))}
        </div>
        <div className="filter-controls">
          <button
            type="button"
            className="stock-filter"
            aria-pressed={availableOnly}
            onClick={() => {
              setHistory([]);
              setAvailableOnly(!availableOnly);
            }}
          >
            <PackageCheck aria-hidden="true" />
            Stok tersedia
          </button>
          {!pos && (
            <label>
              Pesanan
              <select
                aria-label="Pesanan berdasarkan waktu persiapan"
                value={timing}
                onChange={(e) => setTiming(e.target.value)}
              >
                <option value="all">Semua</option>
                <option value="regular">Tanpa pre-order</option>
                <option value="preorder">Pre-order</option>
              </select>
            </label>
          )}
          <label>
            Urutkan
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
          timing !== "all" ||
          availableOnly ||
          sort !== "default") && (
          <div className="row filter-summary">
            <small role="status">
              {!loading && shown.length + " produk ditampilkan"}
            </small>
            <button type="button" onClick={resetFilters}>
              Reset filter
            </button>
          </div>
        )}
      {page === null && (
        <p role="status">
          Pencarian server gagal. Hasil memakai katalog di perangkat.
        </p>
      )}
      {loading && <p role="status">Memuat katalog…</p>}
      <div className="grid" aria-busy={loading}>
        {loading &&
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
                  <Store size={52} aria-hidden="true" />
                </div>
              ))}
            <div className="info">
              <div className="row wrap-row">
                <small>
                  {p.store} · {p.district}
                </small>
                {!pos && (p.preorder_days ?? 0) > 0 && (
                  <span className="po-badge">
                    <Clock size={12} aria-hidden="true" /> Pre-order{" "}
                    {p.preorder_days} hari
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
      {!loading && (next || history.length > 0) && (
        <div className="row pagination wrap-row">
          <button
            type="button"
            disabled={!history.length}
            onClick={() => {
              setHistory(history.slice(0, -1));
              document.getElementById("catalog-title")?.focus();
            }}
          >
            Produk sebelumnya
          </button>
          <span role="status">Halaman {history.length + 1}</span>
          <button
            type="button"
            disabled={!next}
            onClick={() => {
              if (next) setHistory([...history, next]);
              document.getElementById("catalog-title")?.focus();
            }}
          >
            Produk berikutnya
          </button>
        </div>
      )}
      {!loading && !shown.length && (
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
              <button type="button" className="primary" onClick={resetFilters}>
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

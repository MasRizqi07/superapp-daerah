"use client";
import { useState, useEffect, useRef } from "react";
import {
  UserRound,
  ShoppingBag,
  Search,
  MapPin,
  Plus,
  Minus,
  Store,
  ReceiptText,
  ShoppingBasket,
  Leaf,
  ArrowRight,
  X,
  ChevronRight,
  Clock,
} from "lucide-react";
import Dexie from "dexie";
import { Shop, type Account } from "./shop";
import { Profile } from "./profile";
import { OrdersView } from "./orders-view";
import { Landscape, Pack } from "./art";
import {
  amount,
  BANYUWANGI_DISTRICTS,
  calcShippingFee,
  unitPrice,
  type Order,
  type Product,
} from "./types";

type Cart = Record<string, number>;

async function request(path: string, body?: unknown, key?: string) {
  const res = await fetch("/api/v1/" + path, {
    cache: "no-store",
    ...(body
      ? {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-pilot": "local",
            "idempotency-key": key ?? "",
          },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "Coba lagi nanti");
  return data;
}

export default function Home() {
  const [account, setAccount] = useState<Account>({});
  const [products, setProducts] = useState<Product[]>([]),
    [orders, setOrders] = useState<Order[]>([]);
  const [mode, setMode] = useState("Pasar"),
    [query, setQuery] = useState(""),
    [category, setCategory] = useState("Semua"),
    [lite, setLite] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Cart>>({}),
    [cash, setCash] = useState(""),
    [fulfillment, setFulfillment] = useState<"PICKUP" | "COURIER">("PICKUP"),
    [deliveryDistrict, setDeliveryDistrict] = useState("Banyuwangi"),
    [deliveryAddress, setDeliveryAddress] = useState(""),
    [orderNote, setOrderNote] = useState(""),
    [paymentMethod, setPaymentMethod] = useState<"QRIS" | "VA">("QRIS"),
    [online, setOnline] = useState(false),
    [busy, setBusy] = useState(false),
    [message, notice] = useState(""),
    [ready, setReady] = useState(false);

  const db = useRef<Dexie | null>(null),
    dialog = useRef<HTMLDialogElement>(null);
  const pos = mode === "Kasir",
    cart = drafts[mode] || {};

  async function refresh() {
    try {
      const a = await request("session", {});
      setAccount(a);
      await db.current?.table("cache").put(
        {
          name: a.name,
          role: a.role,
          store_id: a.store_id,
          license_deadline: a.license_deadline,
        },
        "store",
      );
      const [p, o] = await Promise.all([request("catalog"), request("orders")]);
      setProducts(p);
      setOrders(o);
      setOnline(true);
      await db.current?.table("cache").put(p, "products");
    } catch {
      setOnline(false);
    }
  }

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator)
      void navigator.serviceWorker.register("/sw.js");
    const local = new Dexie("pasarloka-1");
    local.version(1).stores({ cache: "" });
    db.current = local;
    let alive = true;
    void local
      .table("cache")
      .bulkGet(["products", "drafts", "lite", "store"])
      .then(([p, d, l, a]) => {
        setAccount(a ?? {});
        if (!alive) return;
        setProducts(p ?? []);
        setDrafts(d ?? {});
        setLite(!!l);
        setReady(true);
        void refresh();
      })
      .catch(() =>
        notice("Penyimpanan lokal tidak tersedia. Aktifkan IndexedDB."),
      );
    const offline = () => setOnline(false);
    const timer = setInterval(refresh, 20000);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", offline);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", offline);
      local.close();
    };
  }, []);

  function nav(to: string) {
    setMode(to);
    setCategory("Semua");
    setQuery("");
    setCash("");
    notice("");
    window.scrollTo(0, 0);
  }

  const [activeStore, chooseStore] = useState<number>();
  const allItems = products.filter(
    (p) => cart[p.id] > 0 && (!pos || account.store_id === p.store_id),
  );
  const groups = new Map(allItems.map((p) => [p.store_id, p.store]));
  const store =
    activeStore && groups.has(activeStore)
      ? activeStore
      : allItems[0]?.store_id;
  const selected = allItems.filter((p) => p.store_id === store);

  function clearStore() {
    const next = { ...cart };
    for (const p of selected) delete next[p.id];
    update(next);
  }

  const subtotal = selected.reduce(
    (s, p) => s + cart[p.id] * unitPrice(p, cart[p.id]),
    0,
  );
  const shipping =
    !pos && selected[0]
      ? calcShippingFee(selected[0].district, fulfillment, deliveryDistrict)
      : 0;
  const total = subtotal + shipping;
  const count = allItems.reduce((s, p) => s + cart[p.id], 0);

  function update(next: Cart) {
    const all = { ...drafts, [mode]: next };
    setDrafts(all);
    void db.current
      ?.table("cache")
      .put(all, "drafts")
      .catch(() => notice("Draf belum tersimpan"));
  }

  function add(p: Product, delta: number) {
    notice("");
    chooseStore(p.store_id);
    const q = (cart[p.id] || 0) + delta;
    if (delta > 0 && q > p.available) {
      notice("Jumlah melebihi stok tersedia");
      return;
    }
    update({ ...cart, [p.id]: Math.max(0, q) });
  }

  async function submit(
    action?: string,
    meta?: { reason?: string; note?: string; pin?: string },
  ) {
    if (busy) return;
    setBusy(true);
    notice("");
    try {
      if (action) await request(action, meta ?? {});
      else {
        const body = {
          channel: pos ? "POS" : "ONLINE",
          items: selected.map((p) => ({ id: p.id, qty: cart[p.id] })),
          expected: total,
          cash: pos ? Number(cash) : undefined,
          ...(!pos
            ? {
                fulfillment,
                paymentMethod,
                ...(fulfillment === "COURIER"
                  ? {
                      deliveryDistrict,
                      deliveryAddress: deliveryAddress.trim(),
                    }
                  : {}),
                ...(orderNote.trim() ? { note: orderNote.trim() } : {}),
              }
            : {}),
        };
        const payload = JSON.stringify(body);
        const key = localStorage.getItem(payload) ?? crypto.randomUUID();
        localStorage.setItem(payload, key);
        await request("checkout", body, key);
        localStorage.removeItem(payload);
        clearStore();
        setOrderNote("");
        setDeliveryAddress("");
        setFulfillment("PICKUP");
        dialog.current?.close();
        nav("Pesanan");
      }
      await refresh();
    } catch (e) {
      notice(e instanceof Error ? e.message : "Gagal memproses transaksi");
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function save(data: unknown) {
    const payload = JSON.stringify(data);
    try {
      const key = localStorage.getItem(payload) ?? crypto.randomUUID();
      localStorage.setItem(payload, key);
      await request("merchant", data, key);
      localStorage.removeItem(payload);
      notice("");
      await refresh();
      return true;
    } catch (e) {
      notice(e instanceof Error ? e.message : "Gagal menyimpan");
      return false;
    }
  }

  async function merchantOrderAction(
    orderId: string,
    action: string,
    meta?: { pin?: string; note?: string },
  ) {
    try {
      await request("orders/" + orderId + "/" + action, meta ?? {});
      notice("");
      await refresh();
      return true;
    } catch (e) {
      notice(e instanceof Error ? e.message : "Gagal memperbarui pesanan");
      return false;
    }
  }

  const shown = products.filter(
    (p) =>
      (!pos || p.store_id === account.store_id) &&
      (category === "Semua" || p.category === category) &&
      [p.name, p.store, p.district]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );

  function counter(p: Product) {
    return (
      <div className="counter">
        {cart[p.id] > 0 && (
          <>
            <button
              disabled={busy}
              aria-label={"Kurangi " + p.name}
              onClick={() => add(p, -1)}
            >
              <Minus size={16} />
            </button>
            {cart[p.id]}
          </>
        )}
        <button
          disabled={!ready || busy || !p.available}
          aria-label={"Tambah " + p.name}
          onClick={() => add(p, 1)}
        >
          <Plus size={18} />
        </button>
      </div>
    );
  }

  const courierInvalid =
    !pos && fulfillment === "COURIER" && deliveryAddress.trim().length < 5;

  return (
    <>
      <header>
        <div className="wrap row">
          <strong className="brand">
            <ShoppingBasket />
            PasarLoka
          </strong>
          <nav>
            {["Pasar", "Pesanan", "Kasir", "Akun"].map((s, i) => (
              <button
                key={s}
                className={mode === s ? "active" : ""}
                onClick={() => nav(s)}
              >
                {
                  [
                    <Store key="a" />,
                    <ReceiptText key="b" />,
                    <ShoppingBag key="c" />,
                    <UserRound key="d" />,
                  ][i]
                }
                {s}
              </button>
            ))}
          </nav>
          <button
            aria-pressed={lite}
            className="lite"
            onClick={() => {
              setLite(!lite);
              void db.current?.table("cache").put(!lite, "lite");
            }}
          >
            <Leaf />
            Lite {lite ? "aktif" : ""}
          </button>
          {mode !== "Akun" && mode !== "Pesanan" && (
            <button
              className="primary"
              onClick={() => dialog.current?.showModal()}
            >
              <ShoppingBag />
              {pos ? "Draf" : "Keranjang"} <b>{count}</b>
            </button>
          )}
        </div>
      </header>
      <main className="wrap">
        <div className="row context">
          <span>
            <MapPin />
            Banyuwangi, Jawa Timur
          </span>
          <small>
            {online
              ? "Pilot lokal · Pembayaran simulasi"
              : "Offline · Draf lokal"}
          </small>
        </div>
        {message && <p role="alert">{message}</p>}
        {mode === "Akun" ? (
          <Profile
            products={products.filter((p) => p.store_id === account.store_id)}
            account={account}
            online={online}
            request={request}
            refresh={refresh}
            clear={async () => {
              await db.current?.table("cache").bulkDelete(["drafts", "store"]);
            }}
          />
        ) : mode === "Pesanan" ? (
          <OrdersView
            orders={orders}
            online={online}
            busy={busy}
            onAction={submit}
          />
        ) : (
          <>
            {pos && (
              <Shop
                account={account}
                products={products.filter(
                  (p) => p.store_id === account.store_id,
                )}
                save={save}
                orderAction={merchantOrderAction}
                online={online}
              />
            )}
            {!pos && !lite && (
              <section className="hero">
                <Landscape />
                <div>
                  <small>OLEH-OLEH BANYUWANGI</small>
                  <h1>
                    Dari tanah Blambangan,
                    <br />
                    langsung ke tanganmu.
                  </h1>
                  <a href="#katalog">
                    Jelajahi pasar <ArrowRight />
                  </a>
                </div>
              </section>
            )}
            <section id="katalog">
              <div className="row toolbar">
                <h2>{pos ? "Kasir toko" : "Pasar pilihan"}</h2>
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
              <div className="grid">
                {shown.map((p) => (
                  <article key={p.id} className="product">
                    {!lite &&
                      (p.photo ? (
                        <img
                          className="pack"
                          loading="lazy"
                          width="840"
                          height="585"
                          style={{ height: "auto" }}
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
                            <Clock size={12} /> PO {p.preorder_days}h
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
                      <small>
                        {p.unit} · Stok {p.available}
                      </small>
                      <div className="row">
                        <strong>{amount(unitPrice(p, cart[p.id] || 1))}</strong>
                        {counter(p)}
                      </div>
                      <small>
                        Grosir {p.bulk_min}+ · {amount(p.bulk_price)}
                      </small>
                    </div>
                  </article>
                ))}
              </div>
              {!shown.length && (
                <p>
                  {products.length
                    ? "Produk tidak ditemukan."
                    : ready
                      ? "Katalog belum tersedia. Periksa koneksi."
                      : "Memuat pasar…"}
                </p>
              )}
            </section>
            {count > 0 && (
              <button
                className="float primary"
                onClick={() => dialog.current?.showModal()}
              >
                {count} barang ·{" "}
                {groups.size > 1 ? groups.size + " toko" : amount(total)}{" "}
                <ChevronRight />
              </button>
            )}
          </>
        )}
      </main>
      <dialog ref={dialog} onClose={() => notice("")}>
        <div className="row">
          <h2>{pos ? "Kasir tunai" : "Keranjang"}</h2>
          <button aria-label="Tutup" onClick={() => dialog.current?.close()}>
            <X />
          </button>
        </div>
        {message && <p role="alert">{message}</p>}
        {!count ? (
          <p>Belum ada produk.</p>
        ) : (
          <>
            <div className="choices">
              {groups.size > 1 && (
                <label>
                  Bayar per toko
                  <select
                    aria-label="Pilih toko"
                    value={store}
                    disabled={busy}
                    onChange={(e) => chooseStore(Number(e.target.value))}
                  >
                    {[...groups].map(([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <small>
                {selected[0].store} ({selected[0].district}) ·{" "}
                {pos
                  ? "Penjualan langsung"
                  : fulfillment === "COURIER"
                    ? `Kurir Lokal · +${amount(shipping)}`
                    : "Ambil di toko · Gratis"}
              </small>
            </div>
            {selected.map((p) => (
              <div className="row line" key={p.id}>
                <div>
                  {p.name}
                  <br />
                  <small>
                    {cart[p.id]} × {amount(unitPrice(p, cart[p.id]))}
                  </small>
                </div>
                {counter(p)}
              </div>
            ))}

            {!pos && (
              <div className="checkout-opts">
                <label>
                  Pengiriman
                  <select
                    aria-label="Metode pengiriman"
                    value={fulfillment}
                    onChange={(e) =>
                      setFulfillment(e.target.value as "PICKUP" | "COURIER")
                    }
                  >
                    <option value="PICKUP">Ambil di toko (Gratis)</option>
                    <option value="COURIER">Kurir Lokal Daerah</option>
                  </select>
                </label>
                {fulfillment === "COURIER" && (
                  <>
                    <label>
                      Kec. tujuan
                      <select
                        aria-label="Kecamatan tujuan"
                        value={deliveryDistrict}
                        onChange={(e) => setDeliveryDistrict(e.target.value)}
                      >
                        {BANYUWANGI_DISTRICTS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Alamat desa
                      <input
                        aria-label="Alamat pengantaran"
                        type="text"
                        maxLength={180}
                        placeholder="Jalan / Dusun / RT RW / Patokan"
                        value={deliveryAddress}
                        onChange={(e) => setDeliveryAddress(e.target.value)}
                      />
                    </label>
                  </>
                )}
                <label>
                  Pembayaran
                  <select
                    aria-label="Metode pembayaran"
                    value={paymentMethod}
                    onChange={(e) =>
                      setPaymentMethod(e.target.value as "QRIS" | "VA")
                    }
                  >
                    <option value="QRIS">QRIS Dinamis UMKM</option>
                    <option value="VA">Virtual Account Daerah</option>
                  </select>
                </label>
                <label>
                  Catatan
                  <input
                    aria-label="Catatan pesanan"
                    type="text"
                    maxLength={160}
                    placeholder="Opsional (titip pesan / jam ambil)"
                    value={orderNote}
                    onChange={(e) => setOrderNote(e.target.value)}
                  />
                </label>
              </div>
            )}

            {shipping > 0 && (
              <div className="row">
                <small>Ongkir kurir lokal</small>
                <small>{amount(shipping)}</small>
              </div>
            )}
            <div className="row">
              <h3>Total</h3>
              <strong>{amount(total)}</strong>
            </div>
            {pos ? (
              <>
                <label>
                  Tunai (Rp)
                  <input
                    aria-label="Tunai"
                    type="number"
                    value={cash}
                    onChange={(e) => setCash(e.target.value)}
                  />
                </label>
                <div className="quick-cash">
                  <button type="button" onClick={() => setCash(String(total))}>
                    Uang pas
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCash(String(Math.ceil(total / 50000) * 50000))
                    }
                  >
                    50rb+
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCash(String(Math.ceil(total / 100000) * 100000))
                    }
                  >
                    100rb+
                  </button>
                </div>
                <p>Kembalian {amount(Math.max(0, Number(cash) - total))}</p>
              </>
            ) : (
              <p>
                Reservasi 15 menit. Pembayaran simulasi ({paymentMethod})
                tersedia di Pesanan.
              </p>
            )}
            <button
              className="primary"
              disabled={
                busy ||
                !online ||
                courierInvalid ||
                (pos && Number(cash) < total)
              }
              onClick={() => submit()}
            >
              {!online
                ? "Menunggu koneksi"
                : pos
                  ? "Catat penjualan"
                  : "Buat pesanan"}
            </button>
            <button disabled={busy} onClick={() => clearStore()}>
              Kosongkan toko ini
            </button>
          </>
        )}
      </dialog>
    </>
  );
}

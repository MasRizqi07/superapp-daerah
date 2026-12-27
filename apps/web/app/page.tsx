"use client";
import { useState, useEffect, useRef } from "react";
import {
  UserRound,
  ShoppingBag,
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
} from "lucide-react";
import { request, sendOnce } from "./api";
import Dexie from "dexie";
import { Shop, type Account } from "./shop";
import { Profile } from "./profile";
import { OrdersView } from "./orders-view";
import { Catalog } from "./catalog";
import { Landscape } from "./art";
import {
  amount,
  BANYUWANGI_DISTRICTS,
  calcShippingFee,
  unitPrice,
  type Product,
} from "./types";

type Cart = Record<string, number>;

export default function Home() {
  const [account, setAccount] = useState<Account>({});
  const [products, setProducts] = useState<Product[]>([]);
  const [mode, setMode] = useState("Pasar"),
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

  const pending = useRef<AbortController | null>(null);
  const [syncing, setSyncing] = useState(true);
  const [syncError, setSyncError] = useState("");
  const [cacheError, setCacheError] = useState("");
  const [revision, setRevision] = useState(0);
  const cacheFailed = () =>
    setCacheError(
      "Draf tidak tersimpan di perangkat ini. Biarkan halaman tetap terbuka.",
    );

  async function refresh() {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    setSyncing(true);
    try {
      const a = await request<Account>("session", {}, undefined, signal);
      if (signal.aborted) return;
      setAccount(a);
      const p = await request<Product[]>(
        "catalog",
        undefined,
        undefined,
        signal,
      );
      if (signal.aborted) return;
      setProducts(p);
      setOnline(true);
      setRevision((v) => v + 1);
      setSyncError("");
      void db.current
        ?.table("cache")
        .bulkPut(
          [
            {
              name: a.name,
              role: a.role,
              store_id: a.store_id,
              license_deadline: a.license_deadline,
            },
            p,
          ],
          ["store", "products"],
        )
        .catch(cacheFailed);
    } catch (e) {
      if (signal.aborted) return;
      setOnline(false);
      setSyncError(
        navigator.onLine && e instanceof Error
          ? e.message
          : "Koneksi terputus. Draf bisa dilanjutkan setelah tersambung.",
      );
    } finally {
      if (!signal.aborted) {
        setReady(true);
        setSyncing(false);
        pending.current = null;
      }
    }
  }

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator)
      void navigator.serviceWorker
        .register("/sw.js")
        .catch(() =>
          setCacheError("Halaman belum bisa dibuka ulang saat offline."),
        );
    const local = new Dexie("pasarloka-1");
    local.version(1).stores({ cache: "" });
    db.current = local;
    let alive = true;
    async function initialize() {
      try {
        const [p, d, l, a] = await local
          .table("cache")
          .bulkGet(["products", "drafts", "lite", "store"]);
        if (!alive) return;
        setAccount(a ?? {});
        setProducts(p ?? []);
        setDrafts(d ?? {});
        setLite(!!l);
        if (p?.length) setReady(true);
      } catch {
        if (!alive) return;
        db.current = null;
        cacheFailed();
      }
      if (alive) await refresh();
    }
    void initialize();
    const offline = () => {
      pending.current?.abort();
      pending.current = null;
      setSyncing(false);
      setOnline(false);
      setReady(true);
      setSyncError(
        "Koneksi terputus. Draf bisa dilanjutkan setelah tersambung.",
      );
    };
    const timer = setInterval(() => {
      if (navigator.onLine && !pending.current) void refresh();
    }, 20000);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", offline);
    return () => {
      alive = false;
      pending.current?.abort();
      clearInterval(timer);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", offline);
      local.close();
      db.current = null;
    };
  }, []);

  function nav(to: string) {
    setMode(to);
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
    if (delta > 0 && q > 999) {
      notice("Maksimal 999 unit per produk");
      return;
    }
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
          items: selected.map((p) => ({
            id: p.id,
            qty: cart[p.id],
            expectedPreorderDays: pos ? undefined : (p.preorder_days ?? 0),
          })),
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
        await sendOnce("checkout", account.user_id, body);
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
    try {
      await sendOnce("merchant", account.user_id, data);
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
    meta?: { pin?: string; note?: string; carrier?: string },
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

  function counter(p: Product) {
    return (
      <div className="counter">
        {cart[p.id] > 0 && (
          <>
            <button
              type="button"
              disabled={busy}
              aria-label={"Kurangi " + p.name}
              onClick={() => add(p, -1)}
            >
              <Minus size={16} aria-hidden="true" />
            </button>
            {cart[p.id]}
          </>
        )}
        <button
          type="button"
          disabled={
            !ready ||
            busy ||
            !p.available ||
            cart[p.id] >= Math.min(999, p.available)
          }
          aria-label={"Tambah " + p.name}
          onClick={() => add(p, 1)}
        >
          <Plus size={18} aria-hidden="true" />
        </button>
      </div>
    );
  }

  const storeProducts = products.filter((p) => p.store_id === account.store_id);
  const stockChanged = selected.some((p) => cart[p.id] > p.available);
  const courierInvalid =
    !pos && fulfillment === "COURIER" && deliveryAddress.trim().length < 5;

  return (
    <>
      <a className="skip-link" href="#konten-utama">
        Lompat ke konten utama
      </a>
      <header>
        <div className="wrap row">
          <strong className="brand">
            <ShoppingBasket aria-hidden="true" />
            PasarLoka
          </strong>
          <nav aria-label="Navigasi utama">
            {["Pasar", "Pesanan", "Kasir", "Akun"].map((s, i) => (
              <button
                type="button"
                key={s}
                aria-current={mode === s ? "page" : undefined}
                className={mode === s ? "active" : ""}
                onClick={() => nav(s)}
              >
                {
                  [
                    <Store key="a" aria-hidden="true" />,
                    <ReceiptText key="b" aria-hidden="true" />,
                    <ShoppingBag key="c" aria-hidden="true" />,
                    <UserRound key="d" aria-hidden="true" />,
                  ][i]
                }
                {s}
              </button>
            ))}
          </nav>
          <button
            type="button"
            aria-pressed={lite}
            disabled={!ready}
            className="lite"
            onClick={() => {
              setLite(!lite);
              void db.current
                ?.table("cache")
                .put(!lite, "lite")
                .catch(cacheFailed);
            }}
          >
            <Leaf aria-hidden="true" />
            Lite {lite ? "aktif" : ""}
          </button>
          {mode !== "Akun" && mode !== "Pesanan" && (
            <button
              type="button"
              className="primary"
              onClick={() => dialog.current?.showModal()}
            >
              <ShoppingBag aria-hidden="true" />
              {pos ? "Draf" : "Keranjang"} <b>{count}</b>
            </button>
          )}
        </div>
      </header>
      <main id="konten-utama" className="wrap">
        <div className="row context">
          <span>
            <MapPin aria-hidden="true" />
            Banyuwangi, Jawa Timur
          </span>
          <small>
            {online
              ? "Pilot lokal · Pembayaran simulasi"
              : syncing
                ? "Menghubungkan…"
                : "Offline · Draf lokal"}
          </small>
        </div>
        {cacheError && <p role="status">{cacheError}</p>}
        {syncError && (
          <div className="sync-warning row wrap-row" role="status">
            {syncError}
            <button
              type="button"
              disabled={syncing}
              onClick={() => void refresh()}
            >
              {syncing ? "Menyambungkan…" : "Coba lagi"}
            </button>
          </div>
        )}
        {message && <p role="alert">{message}</p>}
        {mode === "Akun" ? (
          <Profile
            key={account.user_id}
            products={storeProducts}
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
            key={account.user_id}
            revision={revision}
            online={online}
            busy={busy}
            onAction={submit}
          />
        ) : (
          <>
            {pos && (
              <Shop
                account={account}
                products={storeProducts}
                save={save}
                orderAction={merchantOrderAction}
                online={online}
              />
            )}
            {!pos && lite && (
              <h1 className="page-title">PasarLoka · Mode Lite</h1>
            )}
            {!pos && !lite && (
              <section className="hero">
                <Landscape />
                <div>
                  <small>OLEH-OLEH BANYUWANGI</small>
                  <h1>
                    Dari Blambangan,
                    <br />
                    langsung ke rumah.
                  </h1>
                  <a href="#katalog">
                    Lihat produk hari ini <ArrowRight aria-hidden="true" />
                  </a>
                </div>
              </section>
            )}
            {(!pos || account.store_id) && (
              <Catalog
                key={mode}
                online={online}
                products={pos ? storeProducts : products}
                pos={pos}
                ready={ready}
                lite={lite}
                cart={cart}
                counter={counter}
              />
            )}
            {count > 0 && (
              <button
                type="button"
                className="float primary"
                onClick={() => dialog.current?.showModal()}
              >
                {count} barang ·{" "}
                {groups.size > 1 ? groups.size + " toko" : amount(total)}{" "}
                <ChevronRight aria-hidden="true" />
              </button>
            )}
          </>
        )}
      </main>
      <dialog
        aria-labelledby="cart-heading"
        ref={dialog}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        onClose={() => notice("")}
      >
        <div className="row">
          <h2 id="cart-heading">{pos ? "Kasir tunai" : "Keranjang"}</h2>
          <button
            type="button"
            disabled={busy}
            aria-label="Tutup"
            onClick={() => dialog.current?.close()}
          >
            <X aria-hidden="true" />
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
                    {cart[p.id] > p.available && " · Tersedia " + p.available}
                    {!pos && (p.preorder_days ?? 0) > 0 && (
                      <span className="po-badge">
                        Pre-order {p.preorder_days} hari
                      </span>
                    )}
                  </small>
                </div>
                {counter(p)}
              </div>
            ))}

            {!pos && (
              <fieldset className="checkout-opts" disabled={busy}>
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
                        placeholder="Jalan, dusun, RT/RW"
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
                    placeholder="Opsional, misalnya jam ambil"
                    value={orderNote}
                    onChange={(e) => setOrderNote(e.target.value)}
                  />
                </label>
              </fieldset>
            )}

            {courierInvalid && (
              <small role="status">
                Isi alamat pengantaran minimal 5 karakter.
              </small>
            )}
            {stockChanged && (
              <p role="alert">
                Stok berubah. Kurangi jumlah produk yang melebihi stok.
              </p>
            )}
            {selected.length > 50 && (
              <p role="alert">Maksimal 50 jenis produk per pesanan.</p>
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
              type="button"
              className="primary"
              disabled={
                busy ||
                !online ||
                courierInvalid ||
                stockChanged ||
                selected.length > 50 ||
                (pos &&
                  (!Number.isSafeInteger(Number(cash)) || Number(cash) < total))
              }
              onClick={() => submit()}
            >
              {busy
                ? "Memproses…"
                : !online
                  ? "Menunggu koneksi"
                  : pos
                    ? "Catat penjualan"
                    : "Buat pesanan"}
            </button>
            <button type="button" disabled={busy} onClick={() => clearStore()}>
              Kosongkan toko ini
            </button>
          </>
        )}
      </dialog>
    </>
  );
}

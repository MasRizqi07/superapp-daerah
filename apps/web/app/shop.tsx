"use client";
import { useState } from "react";
import { Download, KeyRound, Wallet } from "lucide-react";
import { amount, ORDER_LABELS, type Account, type StoreProduct } from "./types";
import { AuditPanel } from "./audit-panel";

export type { Account } from "./types";

function PreorderField({ days = 0 }: { days?: number }) {
  return (
    <label>
      Pre-order online
      <select name="preorderDays" defaultValue={days}>
        <option value="0">Tanpa pre-order</option>
        {Array.from({ length: 30 }, (_, i) => (
          <option key={i} value={i + 1}>
            {i + 1} hari
          </option>
        ))}
      </select>
    </label>
  );
}

export function Shop({
  account,
  products,
  save,
  orderAction,
  online,
}: {
  account: Account;
  products: { id: number; name: string; available: number }[];
  save: (data: unknown) => Promise<boolean>;
  orderAction: (
    orderId: string,
    action: string,
    meta?: { pin?: string; note?: string; carrier?: string },
  ) => Promise<boolean>;
  online: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [pins, setPins] = useState<Record<string, string>>({}),
    [notes, setNotes] = useState<Record<string, string>>({}),
    [editId, setEditId] = useState<number>(0);

  const catalogList: StoreProduct[] = account.storeProducts ?? [];
  const editing =
    catalogList.find((p) => p.id === editId) ?? catalogList[0] ?? null;

  function form(type: string, button: string, fields: React.ReactNode) {
    return (
      <form
        key={type === "shift_close" ? account.shift?.active?.id : type}
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const f = e.currentTarget;
          const body: Record<string, unknown> = { type };
          for (const [k, v] of new FormData(f)) {
            if (
              [
                "price",
                "bulk",
                "min",
                "stock",
                "delta",
                "product",
                "store",
                "preorderDays",
                "openingCash",
                "closingCash",
                "amount",
              ].includes(k)
            ) {
              body[k] = Number(v);
            } else if (k === "active") {
              body[k] = v === "true";
            } else {
              body[k] = v;
            }
          }
          setBusy(true);
          setMessage("");
          try {
            if (await save(body)) {
              setMessage(button + " berhasil");
              if (type !== "update_product") f.reset();
            }
          } finally {
            setBusy(false);
          }
        }}
      >
        {fields}
        <button className="primary" disabled={busy || !online}>
          {button}
        </button>
      </form>
    );
  }

  function field(
    label: string,
    name: string,
    min?: number,
    defaultValue?: string | number,
  ) {
    return (
      <label>
        {label}
        <input
          required
          name={name}
          type={min === undefined ? "text" : "number"}
          min={min}
          maxLength={80}
          minLength={min === undefined ? 2 : undefined}
          defaultValue={defaultValue}
        />
      </label>
    );
  }

  function renderShiftSection() {
    const active = account.shift?.active;
    const history = account.shift?.history ?? [];
    const expectedNow = active
      ? Number(active.opening_cash) + Number(active.cash_sales)
      : 0;
    return (
      <details>
        <summary>
          Shift laci kasir · {active ? "Sedang buka" : "Belum dibuka"}
        </summary>
        {active ? (
          <>
            <p>
              Dibuka {new Date(active.opened_at).toLocaleTimeString("id-ID")} ·
              Modal awal {amount(active.opening_cash)} · Penjualan tunai shift{" "}
              {amount(active.cash_sales)} · Ekspektasi kas{" "}
              <strong>{amount(expectedNow)}</strong>
            </p>
            {form(
              "shift_close",
              "Tutup shift kasir",
              <>
                <input type="hidden" name="shiftId" value={active.id} />
                {field("Uang fisik dihitung (Rp)", "closingCash", 0)}
                <label>
                  Catatan shift
                  <input
                    name="note"
                    type="text"
                    maxLength={120}
                    placeholder="Opsional"
                  />
                </label>
              </>,
            )}
          </>
        ) : (
          <>
            <p>
              Catat modal uang kembalian awal sebelum melayani transaksi tunai
              agar rekonsiliasi kas akhir hari akurat.
            </p>
            {form(
              "shift_open",
              "Buka shift kasir",
              <>
                {field("Modal kas awal (Rp)", "openingCash", 0)}
                <label>
                  Catatan buka
                  <input
                    name="note"
                    type="text"
                    maxLength={120}
                    placeholder="Contoh: Shift pagi"
                  />
                </label>
              </>,
            )}
          </>
        )}
        {history.length > 0 && (
          <div className="sublist">
            <small>
              <strong>Riwayat 5 rekonsiliasi shift terakhir</strong>
            </small>
            {history.map((h) => (
              <p key={h.id}>
                {new Date(h.closed_at).toLocaleString("id-ID")} · Ekspektasi{" "}
                {amount(h.expected_cash)} · Fisik{" "}
                {amount(h.closing_cash_counted)} · Selisih{" "}
                <strong>
                  {Number(h.variance) >= 0 ? "+" : ""}
                  {amount(h.variance)}
                </strong>
                {h.note ? ` (${h.note})` : ""}
              </p>
            ))}
          </div>
        )}
      </details>
    );
  }

  function renderIncomingOrders(isOwner: boolean) {
    const list = account.incomingOrders ?? [];
    const activeCount = list.filter((o) =>
      ["PAID", "DISPUTED"].includes(o.status),
    ).length;
    return (
      <details open={activeCount > 0}>
        <summary>
          Pesanan online masuk ({list.length}
          {activeCount ? ` · ${activeCount} perlu tindakan` : ""})
        </summary>
        {!list.length && <p>Belum ada pesanan online masuk ke toko ini.</p>}
        {list.map((o) => (
          <section className="subcard" key={o.id}>
            <div className="row wrap-row">
              <strong>
                #{o.id.slice(0, 8)} · {amount(o.total)}
              </strong>
              <span className="badge">
                {ORDER_LABELS[o.status] || o.status} ·{" "}
                {o.fulfillment === "COURIER"
                  ? `Kurir (${o.delivery_district})`
                  : "Pickup toko"}
              </span>
            </div>
            <p>{o.detail}</p>
            {o.tracking ? (
              <p>
                Resi simulasi {o.carrier} · {o.tracking}
              </p>
            ) : (
              o.fulfillment === "COURIER" &&
              o.status === "PAID" && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (busy) return;
                    const carrier = String(
                      new FormData(e.currentTarget).get("carrier"),
                    );
                    setBusy(true);
                    try {
                      if (await orderAction(o.id, "ship", { carrier }))
                        setMessage("Resi simulasi tersimpan.");
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <label>
                    Kurir simulasi
                    <select name="carrier">
                      <option value="LOCAL">Lokal</option>
                      <option value="NATIONAL">Nasional</option>
                      <option value="CARGO">Kargo</option>
                    </select>
                  </label>
                  <button className="primary" disabled={busy || !online}>
                    Buat resi simulasi
                  </button>
                </form>
              )
            )}
            {o.delivery_address && (
              <small className="block-meta">
                Antar ke: {o.delivery_address} (Kec. {o.delivery_district})
              </small>
            )}
            {o.customer_note && (
              <small className="block-meta">
                Catatan pembeli: {o.customer_note}
              </small>
            )}
            {o.dispute_reason && (
              <small className="block-meta">
                Komplain pembeli: {o.dispute_reason}
              </small>
            )}
            {o.status === "PAID" && (
              <div className="inline-pin">
                <label>
                  <KeyRound size={16} aria-hidden="true" />
                  PIN pembeli (6 digit)
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    placeholder="123456"
                    value={pins[o.id] || ""}
                    onChange={(e) =>
                      setPins({
                        ...pins,
                        [o.id]: e.target.value.replace(/\D/g, "").slice(0, 6),
                      })
                    }
                  />
                </label>
                <button
                  type="button"
                  className="primary"
                  disabled={busy || !online || (pins[o.id] || "").length !== 6}
                  onClick={async () => {
                    setBusy(true);
                    setMessage("");
                    try {
                      if (
                        await orderAction(o.id, "pickup", { pin: pins[o.id] })
                      ) {
                        setMessage("Serah terima pesanan terverifikasi");
                      }
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Verifikasi serah terima
                </button>
              </div>
            )}
            {isOwner && o.status === "DISPUTED" && (
              <div className="inline-pin">
                <label>
                  Catatan refund toko
                  <input
                    type="text"
                    maxLength={180}
                    placeholder="Contoh: Disetujui pengembalian dana penuh"
                    value={notes[o.id] || ""}
                    onChange={(e) =>
                      setNotes({ ...notes, [o.id]: e.target.value })
                    }
                  />
                </label>
                <button
                  type="button"
                  disabled={busy || !online}
                  onClick={async () => {
                    setBusy(true);
                    setMessage("");
                    try {
                      if (
                        await orderAction(o.id, "refund", {
                          note:
                            notes[o.id]?.trim() ||
                            "Refund disetujui pemilik toko",
                        })
                      ) {
                        setMessage("Refund pesanan berhasil diproses");
                      }
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Setujui refund toko
                </button>
              </div>
            )}
            {isOwner && o.status === "DELIVERED" && o.settle_ready && (
              <div className="actions">
                <button
                  type="button"
                  className="primary"
                  disabled={busy || !online}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      if (await orderAction(o.id, "release")) {
                        setMessage("Dana escrow berhasil dicairkan ke saldo");
                      }
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Cairkan escrow sekarang
                </button>
              </div>
            )}
          </section>
        ))}
      </details>
    );
  }

  if (!account.store_id)
    return (
      <article>
        <h1 className="page-title">Buka toko lokal</h1>
        <p>
          Gunakan data contoh. Akses toko terikat sesi browser ini selama 7
          hari.
        </p>
        {form(
          "store",
          "Daftar toko",
          <>
            {field("Nama toko", "name")}
            {field("Kecamatan", "district")}
          </>,
        )}
        <details open={!!account.pending}>
          <summary>Gabung sebagai kasir</summary>
          {account.pending && (
            <p role="status">
              Permintaan untuk {account.pending.store} · Kode{" "}
              <strong>{account.pending.code}</strong> berlaku hingga{" "}
              {new Date(account.pending.expires).toLocaleTimeString("id-ID")}.
              Cocokkan kode dengan pemilik lalu muat ulang setelah disetujui.
            </p>
          )}
          {form(
            "apply",
            "Ajukan akses",
            <>
              {field("Nama kasir", "name")}
              {field("Nomor toko", "store", 1)}
            </>,
          )}
          <p>Pengajuan baru menggantikan permintaan sebelumnya.</p>
        </details>
      </article>
    );

  if (account.role !== "OWNER")
    return (
      <article>
        <h1 className="page-title">{account.name}</h1>
        <p>Akses kasir · Penjualan tunai</p>
        {renderShiftSection()}
        {renderIncomingOrders(false)}
        {message && <p role="status">{message}</p>}
      </article>
    );

  const availablePayout = Number(account.wallet?.availablePayout ?? 0);

  return (
    <article>
      <h1 className="page-title">{account.name}</h1>
      <p>
        Dalam Proses Legalisasi · hingga{" "}
        {new Date(account.license_deadline!).toLocaleDateString("id-ID")} ·{" "}
        <a
          className="oss"
          href="https://oss.go.id/"
          target="_blank"
          rel="noreferrer"
        >
          Panduan OSS ↗
        </a>
      </p>
      <p>
        Tunai hari ini {amount(account.cash ?? 0)} · Dana tertahan simulasi{" "}
        {amount(account.held ?? 0)} · Saldo siap cair{" "}
        <strong>{amount(availablePayout)}</strong>
      </p>

      {renderShiftSection()}
      {renderIncomingOrders(true)}

      <details>
        <summary>Dompet escrow & pembukuan CSV</summary>
        {account.wallet && (
          <p>
            Rekonsiliasi lokal · {account.wallet.reconciliation.checked} pesanan
            online, {account.wallet.reconciliation.mismatches} selisih.
          </p>
        )}
        <p>
          <Wallet size={16} aria-hidden="true" /> Total selesai (Settled):{" "}
          <strong>{amount(account.wallet?.settledTotal ?? 0)}</strong> · Sudah
          ditarik: {amount(account.wallet?.paidOut ?? 0)} · Tersedia:{" "}
          <strong>{amount(availablePayout)}</strong>
        </p>
        <small className="block-meta">
          Pesanan online berstatus diterima otomatis cair ke saldo toko setelah
          masa tunggu komplain 24 jam berakhir tanpa sengketa.
        </small>
        {availablePayout >= 10000 &&
          form(
            "payout",
            "Tarik saldo toko",
            <>
              {field("Nominal tarik (min. 10.000)", "amount", 10000)}
              {field("Rekening / QRIS tujuan simulasi", "destination")}
            </>,
          )}
        {!!account.wallet?.payouts?.length && (
          <div className="sublist">
            <small>
              <strong>Riwayat pencairan saldo</strong>
            </small>
            {account.wallet.payouts.map((w) => (
              <p key={w.id}>
                {new Date(w.created_at).toLocaleString("id-ID")} ·{" "}
                <strong>{amount(w.amount)}</strong> → {w.destination}
              </p>
            ))}
          </div>
        )}
        <div className="actions">
          <a
            className="btn-outline"
            href="/api/v1/merchant/ledger.csv"
            download="pembukuan-pasarloka.csv"
          >
            <Download size={16} aria-hidden="true" />
            Unduh pembukuan (.CSV)
          </a>
        </div>
      </details>

      <details>
        <summary>Tim kasir · Toko #{account.store_id}</summary>
        <p>
          Bagikan nomor toko kepada kasir. Muat ulang untuk melihat permintaan
          baru dan cocokkan kode langsung dengan kasir sebelum menyetujui.
        </p>
        {!account.staff?.length && (
          <p>Belum ada kasir atau permintaan aktif.</p>
        )}
        {account.staff?.map((person) => (
          <section key={person.id}>
            <h3>
              {person.name} · {person.id.slice(0, 8)}
            </h3>
            {person.active ? (
              form(
                "revoke",
                "Cabut akses",
                <>
                  <input type="hidden" name="request" value={person.id} />
                  <label>
                    <input type="checkbox" required /> Konfirmasi pencabutan
                  </label>
                </>,
              )
            ) : (
              <>
                {form(
                  "approve",
                  "Setujui kasir",
                  <input type="hidden" name="request" value={person.id} />,
                )}
                {form(
                  "deny",
                  "Tolak",
                  <input type="hidden" name="request" value={person.id} />,
                )}
              </>
            )}
          </section>
        ))}
      </details>

      <details open={!products.length}>
        <summary>Produk & stok</summary>
        {form(
          "product",
          "Tambah produk",
          <>
            {field("Nama produk", "name")}
            {field("Kemasan", "unit")}
            <label>
              Kategori
              <select name="category">
                <option>Hasil bumi</option>
                <option>Minuman</option>
                <option>Camilan</option>
              </select>
            </label>
            {field("Harga satuan", "price", 1)}
            {field("Harga grosir", "bulk", 1)}
            {field("Min. grosir", "min", 2)}
            {field("Stok awal", "stock", 0)}
            <PreorderField />
          </>,
        )}
        {!!products.length &&
          form(
            "adjust",
            "Sesuaikan stok",
            <>
              <label>
                Produk
                <select name="product">
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.available})
                    </option>
                  ))}
                </select>
              </label>
              {field("Perubahan ±", "delta", -100000)}
              {field("Alasan", "reason")}
            </>,
          )}
      </details>

      {catalogList.length > 0 && editing && (
        <details>
          <summary>Kelola & edit katalog ({catalogList.length})</summary>
          <label>
            Pilih SKU toko
            <select
              value={editing.id}
              onChange={(e) => setEditId(Number(e.target.value))}
            >
              {catalogList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ·{" "}
                  {p.active ? `Aktif (${p.available})` : "Diarsipkan"}
                </option>
              ))}
            </select>
          </label>
          {form(
            "update_product",
            "Simpan perubahan produk",
            <div className="edit-grid" key={editing.id}>
              <input type="hidden" name="product" value={editing.id} />
              {field("Ubah nama", "name", undefined, editing.name)}
              {field("Ubah kemasan", "unit", undefined, editing.unit)}
              <label>
                Kategori
                <select name="category" defaultValue={editing.category}>
                  <option>Hasil bumi</option>
                  <option>Minuman</option>
                  <option>Camilan</option>
                </select>
              </label>
              {field("Harga satuan", "price", 1, Number(editing.price))}
              {field("Harga grosir", "bulk", 1, Number(editing.bulk_price))}
              {field("Min. grosir", "min", 2, editing.bulk_min)}
              <PreorderField days={editing.preorder_days} />
              <label>
                Status katalog
                <select
                  name="active"
                  defaultValue={editing.active ? "true" : "false"}
                >
                  <option value="true">Tampilkan di pasar</option>
                  <option value="false">Arsipkan sementara</option>
                </select>
              </label>
            </div>,
          )}
        </details>
      )}

      {!!account.messages?.length && (
        <details>
          <summary>Notifikasi toko</summary>
          {account.messages.map((m) => (
            <p key={m}>{m}</p>
          ))}
        </details>
      )}

      <AuditPanel
        scope="store"
        online={online}
        title="Riwayat audit toko"
        loadLabel="Muat riwayat audit"
        initialItems={account.auditLogs}
      />

      {message && <p role="status">{message}</p>}
    </article>
  );
}

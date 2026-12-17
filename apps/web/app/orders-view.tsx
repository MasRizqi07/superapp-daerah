"use client";
import { useState } from "react";
import { KeyRound, Printer, Truck } from "lucide-react";
import { amount, ORDER_LABELS, type Order } from "./types";
import { ReceiptDialog } from "./receipt";

const ACTION_BUTTONS: Record<string, Record<string, string>> = {
  PENDING: { pay: "Simulasi bayar", cancel: "Batalkan" },
  PAID: { pickup: "Konfirmasi diterima", refund: "Simulasi refund" },
  DELIVERED: { dispute: "Ajukan komplain" },
  DISPUTED: { refund: "Simulasi refund" },
};

export function OrdersView({
  orders,
  online,
  busy,
  onAction,
}: {
  orders: Order[];
  online: boolean;
  busy: boolean;
  onAction: (
    path: string,
    meta?: { reason?: string; note?: string; pin?: string },
  ) => Promise<void>;
}) {
  const [filter, setFilter] = useState("Semua");
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [activeReceipt, setActiveReceipt] = useState<Order | null>(null);

  const filtered = orders.filter((o) => {
    if (filter === "Semua") return true;
    if (filter === "Aktif")
      return ["PENDING", "PAID", "DELIVERED"].includes(o.status);
    if (filter === "Sengketa") return o.status === "DISPUTED";
    if (filter === "Selesai")
      return ["CASH", "SETTLED", "REFUNDED", "CANCELLED", "EXPIRED"].includes(
        o.status,
      );
    return true;
  });

  return (
    <>
      <h1>Pesanan & struk</h1>
      <p>Riwayat transaksi sesi ini · simulasi lokal.</p>

      {orders.length > 0 && (
        <div className="chips">
          {["Semua", "Aktif", "Sengketa", "Selesai"].map((tab) => (
            <button
              key={tab}
              aria-pressed={filter === tab}
              onClick={() => setFilter(tab)}
            >
              {tab}
            </button>
          ))}
        </div>
      )}

      {!filtered.length && <p>Belum ada transaksi.</p>}

      {filtered.map((o) => {
        const shipping = Number(o.shipping_fee || 0);
        return (
          <article key={o.id}>
            <div className="row wrap-row">
              <small>
                #{o.id.slice(0, 8)} ·{" "}
                {new Date(o.created_at).toLocaleString("id-ID")} · {o.store}
              </small>
              <span className="badge">
                {o.payment_method || (o.channel === "POS" ? "CASH" : "QRIS")} ·{" "}
                {o.fulfillment === "COURIER"
                  ? `Kurir Lokal (${o.delivery_district})`
                  : "Ambil di toko"}
              </span>
            </div>

            <h3>{o.detail}</h3>

            <div>
              <strong>{amount(o.total)}</strong> ·{" "}
              {ORDER_LABELS[o.status] || o.status}
              {shipping > 0 && (
                <small> (termasuk ongkir {amount(shipping)})</small>
              )}
            </div>

            {o.pickup_code && o.status === "PAID" && (
              <p className="pin-inline">
                <KeyRound size={15} />
                PIN Serah Terima: <strong>{o.pickup_code}</strong> · berikan ke
                kasir/kurir saat barang diserahkan
              </p>
            )}

            {o.fulfillment === "COURIER" && o.delivery_address && (
              <small className="block-meta">
                <Truck size={14} /> Pengantaran: {o.delivery_address}, Kec.{" "}
                {o.delivery_district}
              </small>
            )}

            {o.customer_note && (
              <small className="block-meta">Catatan: {o.customer_note}</small>
            )}

            {o.dispute_reason && (
              <small className="block-meta">
                Alasan komplain: {o.dispute_reason}
              </small>
            )}

            {o.resolution_note && (
              <small className="block-meta">
                Catatan penyelesaian: {o.resolution_note}
              </small>
            )}

            {o.status === "DELIVERED" && (
              <div className="inline-reason">
                <label>
                  Catatan komplain (opsional)
                  <input
                    type="text"
                    maxLength={200}
                    placeholder="Contoh: kemasan rusak / jumlah kurang"
                    value={reasons[o.id] || ""}
                    onChange={(e) =>
                      setReasons({ ...reasons, [o.id]: e.target.value })
                    }
                  />
                </label>
              </div>
            )}

            <div className="actions">
              {Object.entries(ACTION_BUTTONS[o.status] || {}).map(([a, l]) => (
                <button
                  key={a}
                  disabled={!online || busy}
                  onClick={() =>
                    onAction(
                      "orders/" + o.id + "/" + a,
                      a === "dispute" && reasons[o.id]?.trim().length >= 3
                        ? { reason: reasons[o.id].trim() }
                        : undefined,
                    )
                  }
                >
                  {l}
                </button>
              ))}
              <button onClick={() => setActiveReceipt(o)}>
                <Printer size={16} />
                Struk
              </button>
            </div>
          </article>
        );
      })}

      <ReceiptDialog
        order={activeReceipt}
        onClose={() => setActiveReceipt(null)}
      />
    </>
  );
}

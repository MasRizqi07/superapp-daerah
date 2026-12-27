"use client";
import { useEffect, useRef, useState } from "react";
import { Copy, Printer, X } from "lucide-react";
import { amount, ORDER_LABELS, type Order, type OrderLine } from "./types";

function receiptName(item: OrderLine) {
  return item.preorder_days
    ? `${item.name} (pre-order ${item.preorder_days} hari)`
    : item.name;
}

export function ReceiptDialog({
  order,
  onClose,
}: {
  order: Order | null;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [copyStatus, setCopyStatus] = useState("");
  useEffect(() => {
    if (!copyStatus) return;
    const timer = setTimeout(() => setCopyStatus(""), 3000);
    return () => clearTimeout(timer);
  }, [copyStatus]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (order && !el.open) el.showModal();
    if (!order && el.open) el.close();
  }, [order]);

  if (!order) return null;

  const shipping = Number(order.shipping_fee || 0);
  const subtotal = Number(order.total) - shipping;
  const refCode = order.id.slice(0, 8).toUpperCase();
  const vaNumber =
    "7801 " + order.id.replace(/\D/g, "").padEnd(10, "4").slice(0, 10);

  function buildTextReceipt() {
    if (!order) return "";
    const lines = [
      `STRUK PASARLOKA · #${refCode}`,
      `Toko: ${order.store}${order.district ? " (" + order.district + ")" : ""}`,
      `Waktu: ${new Date(order.created_at).toLocaleString("id-ID")}`,
      `Status: ${ORDER_LABELS[order.status] || order.status}`,
      "------------------------",
      ...(order.items?.length
        ? order.items.map(
            (i) =>
              `${receiptName(i)} (${i.qty} x ${amount(i.price)}) = ${amount(i.qty * i.price)}`,
          )
        : [order.detail]),
    ];
    if (shipping > 0) lines.push(`Ongkir Kurir Lokal: ${amount(shipping)}`);
    lines.push("------------------------");
    lines.push(`TOTAL: ${amount(order.total)}`);
    return lines.join("\n");
  }

  async function copySummary() {
    try {
      await navigator.clipboard.writeText(buildTextReceipt());
      setCopyStatus("Struk disalin tanpa PIN.");
    } catch {
      setCopyStatus("Gagal menyalin. Periksa izin papan klip.");
    }
  }

  return (
    <dialog
      aria-label="Struk transaksi"
      ref={ref}
      className="receipt-modal"
      onClose={onClose}
    >
      <div className="row no-print">
        <h2>Struk #{refCode}</h2>
        <button type="button" aria-label="Tutup struk" onClick={onClose}>
          <X aria-hidden="true" />
        </button>
      </div>
      <div className="receipt-paper">
        <div className="receipt-head">
          <strong>PASARLOKA BANYUWANGI</strong>
          <small>
            {order.store}
            {order.district ? ` · Kec. ${order.district}` : ""}
          </small>
          <small>
            #{refCode} · {new Date(order.created_at).toLocaleString("id-ID")}
          </small>
        </div>

        <div className="receipt-meta">
          <span>Status: {ORDER_LABELS[order.status] || order.status}</span>
          <span>
            Metode:{" "}
            {order.payment_method ||
              (order.channel === "POS" ? "CASH" : "QRIS")}{" "}
            ·{" "}
            {order.fulfillment === "COURIER"
              ? `Kurir Lokal (${order.delivery_district})`
              : "Ambil di toko"}
          </span>
        </div>

        {order.status === "PENDING" && (
          <div className="pay-box">
            {order.payment_method === "VA" ? (
              <>
                <small>Simulasi Virtual Account Bank Daerah</small>
                <strong>{vaNumber}</strong>
              </>
            ) : (
              <>
                <small>Simulasi QRIS Dinamis UMKM</small>
                <strong>NMID: ID1026{refCode}BWI</strong>
              </>
            )}
            {order.expires_at && (
              <small>
                Berlaku s/d{" "}
                {new Date(order.expires_at).toLocaleTimeString("id-ID")}
              </small>
            )}
          </div>
        )}

        <div className="receipt-items">
          {order.items?.length ? (
            order.items.map((item, idx) => (
              <div className="row receipt-line" key={idx}>
                <div>
                  {receiptName(item)}
                  <br />
                  <small>
                    {item.qty} × {amount(item.price)}
                  </small>
                </div>
                <strong>{amount(item.qty * item.price)}</strong>
              </div>
            ))
          ) : (
            <p>{order.detail}</p>
          )}
        </div>

        <div className="receipt-totals">
          {shipping > 0 && (
            <>
              <div className="row">
                <small>Subtotal produk</small>
                <small>{amount(subtotal)}</small>
              </div>
              <div className="row">
                <small>Kurir lokal ({order.delivery_district})</small>
                <small>{amount(shipping)}</small>
              </div>
            </>
          )}
          <div className="row">
            <strong>Total</strong>
            <strong>{amount(order.total)}</strong>
          </div>
          {order.cash_received && (
            <>
              <div className="row">
                <small>Tunai diterima</small>
                <small>{amount(order.cash_received)}</small>
              </div>
              <div className="row">
                <small>Kembalian</small>
                <small>{amount(order.change_due || 0)}</small>
              </div>
            </>
          )}
        </div>

        {order.delivery_address && (
          <p className="receipt-note">
            Alamat antar: {order.delivery_address} ({order.delivery_district})
          </p>
        )}
        {order.customer_note && (
          <p className="receipt-note">Catatan: {order.customer_note}</p>
        )}
        {order.dispute_reason && (
          <p className="receipt-note">Komplain: {order.dispute_reason}</p>
        )}
        {order.resolution_note && (
          <p className="receipt-note">Keputusan: {order.resolution_note}</p>
        )}
        <small className="receipt-foot">
          Pilot lokal PasarLoka · Simulasi transaksi tanpa pemindahan dana nyata
        </small>
      </div>

      <div className="actions no-print">
        <button
          type="button"
          className="primary"
          onClick={() => window.print()}
        >
          <Printer aria-hidden="true" />
          Cetak struk
        </button>
        <button type="button" onClick={copySummary}>
          <Copy aria-hidden="true" />
          Salin teks WA
        </button>
      </div>
      <p className="no-print" role="status">
        {copyStatus}
      </p>
    </dialog>
  );
}

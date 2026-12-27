"use client";
import { request } from "./api";
import { useState, useEffect } from "react";
import { KeyRound, Printer, Truck } from "lucide-react";
import { amount, ORDER_LABELS, type Order } from "./types";
import { ReceiptDialog } from "./receipt";

const ACTION_BUTTONS: Record<string, Record<string, string>> = {
  PENDING: { pay: "Simulasi bayar", cancel: "Batalkan" },
  PAID: { pickup: "Konfirmasi diterima", refund: "Simulasi refund" },
  DELIVERED: { dispute: "Ajukan komplain" },
  DISPUTED: { refund: "Simulasi refund" },
};

const filters = [
  ["all", "Semua"],
  ["active", "Aktif"],
  ["disputes", "Sengketa"],
  ["completed", "Selesai"],
] as const;
const pageSize = 10;
const formatTime = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
});

function useHistory(online: boolean, revision: number) {
  const [view, setView] = useState("all");
  const [stack, setStack] = useState<string[]>([]);
  const [rows, setRows] = useState<Order[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [retry, reload] = useState(0);
  const before = stack.at(-1);
  useEffect(() => {
    if (!online) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    const query = new URLSearchParams({ view, limit: String(pageSize + 1) });
    if (before) query.set("before", before);
    setLoading(true);
    setError("");
    void request<Order[]>(
      "orders?" + query,
      undefined,
      undefined,
      controller.signal,
    )
      .then((data) => {
        if (!controller.signal.aborted) setRows(data);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError("Riwayat belum bisa diperbarui.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [online, revision, before, view, retry]);

  function navigate(next: string[], tab = view) {
    setStack(next);
    setView(tab);
    setError("");
    setRows([]);
    setLoading(true);
    window.scrollTo(0, 0);
  }

  return {
    orders: rows.slice(0, pageSize),
    view,
    loading,
    error,
    refresh: () => reload((n) => n + 1),
    select: (tab: string) => navigate([], tab),
    previous: before ? () => navigate(stack.slice(0, -1)) : undefined,
    next:
      rows.length > pageSize
        ? () => navigate([...stack, rows[pageSize - 1].id])
        : undefined,
    page: stack.length + 1,
  };
}

export function OrdersView({
  revision,
  online,
  busy,
  onAction,
}: {
  revision: number;
  online: boolean;
  busy: boolean;
  onAction: (
    path: string,
    meta?: { reason?: string; note?: string; pin?: string },
  ) => Promise<void>;
}) {
  const history = useHistory(online, revision);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [receiptId, setReceiptId] = useState<string>();
  const activeReceipt =
    history.orders.find((order) => order.id === receiptId) ?? null;
  const [now, setNow] = useState(Date.now);
  const ticking = history.orders.some(
    (o) => o.status === "PENDING" || o.status === "DELIVERED",
  );
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);

  return (
    <>
      <h1>Pesanan & struk</h1>
      <p>Riwayat transaksi akun ini · Waktu Indonesia Barat</p>
      <div className="chips">
        {filters.map(([id, tab]) => (
          <button
            type="button"
            key={id}
            disabled={!online || busy}
            aria-pressed={history.view === id}
            onClick={() => {
              if (history.view !== id) history.select(id);
            }}
          >
            {tab}
          </button>
        ))}
      </div>
      {history.error && (
        <div role="alert">
          {history.error}{" "}
          <button type="button" onClick={history.refresh}>
            Coba lagi
          </button>
        </div>
      )}
      {!history.orders.length && !history.error && (
        <p role="status">
          {!online
            ? "Sambungkan perangkat untuk melihat riwayat."
            : history.loading
              ? "Memuat pesanan…"
              : "Belum ada transaksi di sini."}
        </p>
      )}

      {history.orders.map((o) => {
        const paymentDeadline =
          o.status === "PENDING" && o.expires_at
            ? Date.parse(o.expires_at)
            : null;
        const complaintDeadline =
          o.status === "DELIVERED" && o.delivered_at
            ? Date.parse(o.delivered_at) + 86400000
            : null;
        const remaining = paymentDeadline
          ? Math.max(0, Math.ceil((paymentDeadline - now) / 1000))
          : 0;
        const late = complaintDeadline !== null && now >= complaintDeadline;
        const shortReason =
          (reasons[o.id]?.trim().length ?? 0) > 0 &&
          reasons[o.id].trim().length < 3;
        const shipping = Number(o.shipping_fee || 0);
        return (
          <article key={o.id}>
            <div className="row wrap-row">
              <small>
                #{o.id.slice(0, 8)} ·{" "}
                {formatTime.format(new Date(o.created_at))} · {o.store}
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

            {o.channel === "ONLINE" && (
              <>
                {o.shipment && (
                  <p>
                    Resi simulasi {o.shipment.carrier} · {o.shipment.tracking}
                  </p>
                )}
                {o.status === "PENDING" && o.payments?.includes("DECLINED") && (
                  <p role="status">
                    Simulasi pembayaran ditolak. Coba bayar lagi sebelum
                    reservasi berakhir.
                  </p>
                )}
                <details>
                  <summary>Simulasi DOKU dan WhatsApp</summary>
                  <p>Riwayat pembayaran lokal</p>
                  {o.payments?.length ? (
                    <ol>
                      {o.payments.map((event) => (
                        <li key={event}>
                          {
                            (
                              {
                                PAID: "Dana ditahan",
                                DECLINED: "Ditolak",
                                REFUNDED: "Pengembalian dana",
                                SETTLED: "Pencairan ke saldo toko",
                              } as Record<string, string>
                            )[event]
                          }{" "}
                          · {amount(o.total)}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p>Belum ada percobaan pembayaran.</p>
                  )}
                  {o.status === "PENDING" &&
                    !o.payments?.includes("DECLINED") && (
                      <button
                        type="button"
                        className="btn-outline"
                        disabled={!online || busy || !remaining}
                        onClick={() => onAction("orders/" + o.id + "/decline")}
                      >
                        Uji pembayaran ditolak
                      </button>
                    )}
                  <p>Pratinjau WhatsApp · Tidak ada pesan yang dikirim.</p>
                  {o.notifications?.length ? (
                    <ol>
                      {o.notifications.map((event) => (
                        <li key={event}>
                          Pesanan #{o.id.slice(0, 8)} · {ORDER_LABELS[event]}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p>Menunggu pembaruan dari antrean.</p>
                  )}
                </details>
              </>
            )}
            {o.pickup_code && o.status === "PAID" && (
              <p className="pin-inline">
                <KeyRound size={15} aria-hidden="true" />
                PIN Serah Terima: <strong>{o.pickup_code}</strong> · berikan ke
                kasir/kurir saat barang diserahkan
              </p>
            )}

            {o.fulfillment === "COURIER" && o.delivery_address && (
              <small className="block-meta">
                <Truck size={14} aria-hidden="true" /> Pengantaran:{" "}
                {o.delivery_address}, Kec. {o.delivery_district}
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

            {paymentDeadline && (
              <p className="deadline">
                {remaining
                  ? "Sisa waktu bayar " +
                    Math.floor(remaining / 60) +
                    ":" +
                    String(remaining % 60).padStart(2, "0")
                  : "Waktu bayar habis. Menunggu pembaruan status."}
              </p>
            )}
            {complaintDeadline && (
              <p className="deadline">
                {late
                  ? "Masa komplain berakhir."
                  : "Komplain hingga " +
                    formatTime.format(complaintDeadline) +
                    " WIB"}
              </p>
            )}
            {o.status === "DELIVERED" && !late && (
              <div className="inline-reason">
                <label>
                  Catatan komplain (opsional)
                  <input
                    type="text"
                    maxLength={200}
                    placeholder="Contoh: kemasan rusak / jumlah kurang"
                    aria-invalid={shortReason}
                    value={reasons[o.id] || ""}
                    onChange={(e) =>
                      setReasons({ ...reasons, [o.id]: e.target.value })
                    }
                  />
                </label>
              </div>
            )}

            {shortReason && !late && (
              <small role="alert">
                Isi minimal 3 karakter atau kosongkan catatan.
              </small>
            )}
            <div className="actions">
              {Object.entries(ACTION_BUTTONS[o.status] || {}).map(([a, l]) => (
                <button
                  type="button"
                  key={a}
                  disabled={
                    history.loading ||
                    !online ||
                    busy ||
                    !!history.error ||
                    (a === "pay" && !!paymentDeadline && !remaining) ||
                    (a === "dispute" && (late || shortReason))
                  }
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
              <button type="button" onClick={() => setReceiptId(o.id)}>
                <Printer size={16} aria-hidden="true" />
                Struk
              </button>
            </div>
          </article>
        );
      })}

      {(history.previous || history.next) && (
        <div className="row wrap-row pagination">
          <button
            type="button"
            disabled={!online || busy || !history.previous}
            onClick={history.previous}
          >
            Lebih baru
          </button>
          <small>Halaman {history.page}</small>
          <button
            type="button"
            disabled={!online || busy || !history.next}
            onClick={history.next}
          >
            Lebih lama
          </button>
        </div>
      )}
      <ReceiptDialog
        key={receiptId}
        order={activeReceipt}
        onClose={() => setReceiptId(undefined)}
      />
    </>
  );
}

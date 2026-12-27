"use client";
import { useState } from "react";
import { request } from "./api";
import { AUDIT_ACTION_LABELS, type AuditEntry } from "./types";

const PREFIX_OPTIONS = [
  ["all", "Semua aktivitas"],
  ["order.", "Pesanan"],
  ["shift.", "Shift kasir"],
  ["product.", "Produk"],
  ["inventory.", "Stok"],
  ["wallet.", "Dompet"],
  ["staff.", "Staf toko"],
  ["store.", "Toko & izin"],
  ["review.", "Peninjauan"],
  ["regional.", "Layanan daerah"],
  ["webhook.", "Webhook provider"],
] as const;

const formatTime = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
});

type AuditPage = {
  items: AuditEntry[];
  next: number | null;
};

export function AuditPanel({
  scope,
  online,
  title,
  loadLabel,
  initialItems,
}: {
  scope: "store" | "all";
  online: boolean;
  title: string;
  loadLabel: string;
  initialItems?: AuditEntry[];
}) {
  const [prefix, setPrefix] = useState("all");
  const [stack, setStack] = useState<number[]>([]);
  const [items, setItems] = useState<AuditEntry[]>(initialItems ?? []);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(Boolean(initialItems?.length));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function fetchPage(nextPrefix: string, nextStack: number[]) {
    if (!online || loading) return;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        scope,
        prefix: nextPrefix,
        limit: "10",
      });
      const before = nextStack.at(-1);
      if (before !== undefined) params.set("before", String(before));
      const res = await request<AuditPage>("audit?" + params.toString());
      setItems(res.items);
      setNextCursor(res.next);
      setStack(nextStack);
      setLoaded(true);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Riwayat audit gagal dimuat. Coba lagi.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <details>
      <summary>{title}</summary>
      <div className="audit-toolbar">
        <label>
          Kategori audit
          <select
            aria-label={"Filter " + title}
            value={prefix}
            disabled={loading || !online}
            onChange={(e) => {
              const value = e.target.value;
              setPrefix(value);
              if (loaded) void fetchPage(value, []);
            }}
          >
            {PREFIX_OPTIONS.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="btn-outline"
          disabled={loading || !online}
          onClick={() => void fetchPage(prefix, [])}
        >
          {loading ? "Memuat…" : loadLabel}
        </button>
      </div>
      {!online && <p role="status">Sambungkan perangkat untuk memuat audit.</p>}
      {error && (
        <div role="alert" className="row wrap-row">
          <span>{error}</span>
          <button
            type="button"
            disabled={loading || !online}
            onClick={() => void fetchPage(prefix, stack)}
          >
            Coba lagi
          </button>
        </div>
      )}
      {loading && <p role="status">Memuat catatan audit…</p>}
      {!loading && !error && loaded && items.length === 0 && (
        <p role="status">Belum ada catatan audit untuk filter ini.</p>
      )}
      {!loading && items.length > 0 && (
        <div className="sublist">
          {items.map((entry) => (
            <div className="line audit-row" key={entry.id}>
              <div>
                <strong>
                  {AUDIT_ACTION_LABELS[entry.action] ?? entry.action}
                </strong>
                {scope === "all" && entry.store_name && (
                  <small> · {entry.store_name}</small>
                )}
                {entry.detail && (
                  <small className="block-meta">{entry.detail}</small>
                )}
                <small className="block-meta">
                  Target #{entry.target.slice(0, 8)} ·{" "}
                  {formatTime.format(new Date(entry.created_at))} WIB
                </small>
              </div>
            </div>
          ))}
        </div>
      )}
      {(stack.length > 0 || nextCursor !== null) && (
        <div className="row wrap-row pagination">
          <button
            type="button"
            disabled={loading || !online || stack.length === 0}
            onClick={() => void fetchPage(prefix, stack.slice(0, -1))}
          >
            Lebih baru
          </button>
          <small>Halaman {stack.length + 1}</small>
          <button
            type="button"
            disabled={loading || !online || nextCursor === null}
            onClick={() =>
              nextCursor !== null &&
              void fetchPage(prefix, [...stack, nextCursor])
            }
          >
            Lebih lama
          </button>
        </div>
      )}
    </details>
  );
}

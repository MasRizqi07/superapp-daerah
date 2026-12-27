"use client";
import { useEffect, useState } from "react";
import { request, sendOnce } from "./api";

const services = {
  JASTIP: "Titip belanja",
  HARVEST: "Pesan hasil panen",
  COURIER: "Kurir lokal",
  CARGO: "Kargo",
  BUMDES: "Kerja sama BUMDes",
  PJP: "Informasi agen PJP",
};
const states = {
  OPEN: "Menunggu toko",
  ACCEPTED: "Disetujui toko",
  DECLINED: "Ditolak toko",
  CANCELLED: "Dibatalkan",
  DONE: "Selesai",
};
type Overview = {
  stores: { id: number; name: string; district: string }[];
  requests: {
    id: string;
    name: string;
    details: string;
    service: keyof typeof services;
    state: keyof typeof states;
    mine: boolean;
  }[];
};

export function Regional({ user, online }: { user: string; online: boolean }) {
  const [data, setData] = useState<Overview>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [version, reload] = useState(0);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    async function load() {
      try {
        const next = await request<Overview>(
          "regional",
          undefined,
          undefined,
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setData(next);
          setError(false);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [user, online, version]);
  function refresh() {
    setError(false);
    setData(undefined);
    reload((v) => v + 1);
  }
  async function submit(body: unknown) {
    if (busy || !online) return;
    setBusy(true);
    setFeedback("");
    try {
      await sendOnce("regional", user, body);
      setFeedback("Permintaan tersimpan di pilot lokal.");
      refresh();
    } catch (e) {
      setFeedback(
        e instanceof Error ? e.message : "Gagal menyimpan. Muat ulang daftar.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="regional">
      <h2>Layanan daerah</h2>
      <p>
        Simulasi permintaan ke toko yang lolos peninjauan internal. Tidak ada
        transfer uang atau pemesanan kurir sungguhan. Gunakan data contoh tanpa
        PIN atau nomor rekening.
      </p>
      {feedback && <p role="status">{feedback}</p>}
      {!online ? (
        <p>Sambungkan perangkat untuk melihat permintaan.</p>
      ) : (
        <>
          <button
            type="button"
            className="btn-outline"
            disabled={busy || (!data && !error)}
            onClick={refresh}
          >
            Muat ulang daftar
          </button>
          {error ? (
            <p role="alert">Daftar gagal dimuat. Coba muat ulang.</p>
          ) : !data ? (
            <p role="status">Memuat layanan daerah…</p>
          ) : (
            <>
              {data.stores.length ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const fields = new FormData(e.currentTarget);
                    void submit({
                      action: "create",
                      store: Number(fields.get("store")),
                      service: fields.get("service"),
                      details: fields.get("details"),
                    });
                  }}
                >
                  <label>
                    Toko tujuan
                    <select name="store" required>
                      {data.stores.map((s) => (
                        <option value={s.id} key={s.id}>
                          {s.name} · {s.district}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Jenis layanan
                    <select name="service">
                      {Object.entries(services).map(([id, label]) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Rincian permintaan
                    <textarea
                      name="details"
                      required
                      minLength={5}
                      maxLength={240}
                      rows={3}
                    />
                  </label>
                  <button className="primary" disabled={busy}>
                    {busy ? "Menyimpan…" : "Ajukan permintaan"}
                  </button>
                </form>
              ) : (
                <p>
                  Belum ada toko lain yang lolos peninjauan. Coba lagi setelah
                  operator menyetujui toko.
                </p>
              )}
              <h3>Riwayat permintaan</h3>
              {!data.requests.length && (
                <p>Belum ada permintaan masuk atau keluar.</p>
              )}
              {data.requests.map((r) => {
                const action = (state: keyof typeof states, label: string) => (
                  <button
                    type="button"
                    className="btn-outline"
                    disabled={busy}
                    onClick={() =>
                      submit({ action: "update", id: r.id, state })
                    }
                  >
                    {label}
                  </button>
                );
                return (
                  <section className="line" key={r.id}>
                    <strong>
                      {services[r.service]} ·{" "}
                      {r.mine ? "Ke " + r.name : "Masuk"}
                    </strong>
                    <p>{r.details}</p>
                    <small>{states[r.state]}</small>
                    <div className="actions">
                      {r.state === "OPEN" &&
                        (r.mine ? (
                          action("CANCELLED", "Batalkan permintaan")
                        ) : (
                          <>
                            {action("ACCEPTED", "Terima permintaan")}
                            {action("DECLINED", "Tolak permintaan")}
                          </>
                        ))}
                      {r.mine &&
                        r.state === "ACCEPTED" &&
                        action("DONE", "Konfirmasi selesai")}
                    </div>
                  </section>
                );
              })}
            </>
          )}
        </>
      )}
    </article>
  );
}

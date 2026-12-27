"use client";
import { useState } from "react";
import {
  BarChart3,
  Gavel,
  KeyRound,
  Server,
  ShieldCheck,
  Store,
} from "lucide-react";
import {
  startRegistration,
  startAuthentication,
} from "@simplewebauthn/browser";
import { amount, type Account } from "./types";
import { Regional } from "./regional";
import { AuditPanel } from "./audit-panel";

export function Profile({
  products,
  account: a,
  online,
  request,
  refresh,
  clear,
}: {
  products: { name: string; id: number }[];
  account: Account;
  online: boolean;
  request: (path: string, body: unknown) => Promise<unknown>;
  refresh: () => Promise<void>;
  clear: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [disputeNotes, setDisputeNotes] = useState<Record<string, string>>({});
  const disabled = busy || !online;
  const [setup, setSetup] = useState("");
  const [backup, setBackup] = useState("");
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState("");

  function factor(action: "start" | "activate" | "rotate") {
    void run(async () => {
      const result = (await request(
        "factors",
        action === "start" ? { action } : { action, code },
      )) as { setupKey?: string; recoveryCode?: string };
      setSetup(result.setupKey ?? "");
      setBackup(result.recoveryCode ?? "");
      setCode("");
      await refresh();
    });
  }

  async function run(fn: () => Promise<void>) {
    if (disabled) return;
    setBusy(true);
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setMessage(
        e instanceof Error && e.name === "Error"
          ? e.message
          : "Proses dibatalkan atau passkey tidak tersedia di perangkat ini.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function auth(mode: "login" | "register" | "logout" | "recover") {
    if (
      mode !== "register" &&
      !confirm(
        "Ganti sesi dan bersihkan draf di perangkat ini? Akses tamu tanpa passkey tidak dapat dipulihkan.",
      )
    )
      return;
    await run(async () => {
      let response: unknown = {};
      if (mode !== "logout") {
        const optionsJSON = await request(
          "identity/options/" + mode,
          mode === "recover" ? { recoveryCode: recovery } : {},
        );
        response =
          mode !== "login"
            ? await startRegistration({
                optionsJSON: optionsJSON as Parameters<
                  typeof startRegistration
                >[0]["optionsJSON"],
              })
            : await startAuthentication({
                optionsJSON: optionsJSON as Parameters<
                  typeof startAuthentication
                >[0]["optionsJSON"],
              });
      }
      await request(
        "identity/finish/" + mode,
        mode === "login" || mode === "recover"
          ? {
              ...(response as object),
              code,
              recoveryCode: mode === "recover" ? recovery : undefined,
            }
          : response,
      );
      if (mode === "register") {
        await refresh();
        setMessage("Passkey tersimpan.");
      } else {
        try {
          await clear();
        } finally {
          window.location.reload();
        }
      }
    });
  }

  async function mediateDispute(orderId: string, action: "refund" | "release") {
    await run(async () => {
      const note =
        disputeNotes[orderId]?.trim() ||
        (action === "refund"
          ? "Mediasi operator: dana dikembalikan ke pembeli"
          : "Mediasi operator: dana diteruskan ke penjual");
      await request("orders/" + orderId + "/" + action, { note });
      await refresh();
      setMessage("Keputusan sengketa tersimpan.");
    });
  }

  async function renewLicense(storeId: number) {
    await run(async () => {
      await request("account", {
        type: "renew_license",
        store: storeId,
        months: 6,
      });
      await refresh();
      setMessage("Masa izin OSS toko diperpanjang 6 bulan.");
    });
  }

  function form(
    type: "photo" | "profile" | "submit" | "review",
    label: string,
    id?: string,
  ) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const formEl = e.currentTarget;
          const fields: Record<string, unknown> = Object.fromEntries(
            new FormData(formEl),
          );
          void run(async () => {
            if (fields.image instanceof File) {
              if (fields.image.size > 1572864)
                throw Error("Batas ukuran gambar 1,5 MiB.");
              if (fields.image.size) {
                const file = fields.image;
                fields.image = await new Promise<string>((resolve, reject) => {
                  const reader = new FileReader();
                  reader.onload = () =>
                    resolve(String(reader.result).split(",")[1]);
                  reader.onerror = () => reject(Error("Gambar gagal dibaca"));
                  reader.readAsDataURL(file);
                });
              } else delete fields.image;
            }
            if (type === "photo") fields.product = Number(fields.product);
            await request("account", { type, id, ...fields });
            formEl.reset();
            await refresh();
            setMessage("Perubahan tersimpan.");
          });
        }}
      >
        {(type === "submit" || type === "photo") && (
          <label>
            {type === "submit"
              ? "Lampiran contoh (privat)"
              : "Foto produk (publik)"}
            <input
              type="file"
              name="image"
              accept="image/jpeg,image/png"
              required={type === "photo"}
            />
          </label>
        )}
        {type === "photo" ? (
          <label>
            Pilih produk
            <select name="product">
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        ) : type === "profile" ? (
          <label>
            Nama tampilan
            <input
              name="name"
              required
              minLength={2}
              maxLength={60}
              defaultValue={a.display_name || ""}
            />
          </label>
        ) : (
          <>
            {id && (
              <label>
                Keputusan
                <select name="state">
                  <option value="REVISION">Perlu perbaikan</option>
                  <option value="APPROVED">Setujui</option>
                </select>
              </label>
            )}
            <label>
              {id ? "Catatan peninjau" : "Deskripsi usaha"}
              <input name="note" required minLength={5} maxLength={300} />
            </label>
          </>
        )}
        <button disabled={disabled} className="primary">
          {label}
        </button>
      </form>
    );
  }

  const sales = a.sales ?? [],
    max = Math.max(1, ...sales.map((s) => Number(s.amount)));

  return (
    <div className="profile">
      <h1>{a.display_name || "Akun saya"}</h1>
      {message && <p role="status">{message}</p>}
      <div className="panels">
        <article>
          <KeyRound aria-hidden="true" />
          <h2>{a.verified ? "Passkey aktif" : "Sesi tamu"}</h2>
          {a.verified ? (
            <>
              <p>ID akun · {a.user_id}</p>
              {form("profile", "Simpan profil")}
              {a.factorConfigured && (
                <section className="factor">
                  <h3>Verifikasi dua langkah {a.mfa ? "aktif" : ""}</h3>
                  {!a.mfa && !setup && (
                    <button
                      type="button"
                      className="primary"
                      disabled={disabled}
                      onClick={() => factor("start")}
                    >
                      Hubungkan autentikator
                    </button>
                  )}
                  {setup && (
                    <p>
                      Masukkan kunci ini di aplikasi autentikator dalam 10
                      menit. Pilih TOTP 6 digit, 30 detik.<code>{setup}</code>
                    </p>
                  )}
                  {backup ? (
                    <>
                      <p>
                        Simpan kode pemulihan sekali pakai ini di tempat
                        terpisah. Sesi lain sudah ditutup.
                      </p>
                      <code>{backup}</code>
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => setBackup("")}
                      >
                        Saya sudah menyimpan kode
                      </button>
                    </>
                  ) : (
                    (setup || a.mfa) && (
                      <>
                        <label>
                          Kode autentikator
                          <input
                            type="password"
                            autoComplete="one-time-code"
                            inputMode="numeric"
                            maxLength={6}
                            value={code}
                            onChange={(e) => setCode(e.target.value)}
                          />
                        </label>
                        {a.mfa && (
                          <p>
                            Kode baru menggantikan kode pemulihan lama dan
                            menutup sesi lain. Buat kode baru setelah mengganti
                            passkey.
                          </p>
                        )}
                        <button
                          type="button"
                          className="primary"
                          disabled={disabled || !/^\d{6}$/.test(code)}
                          onClick={() => factor(a.mfa ? "rotate" : "activate")}
                        >
                          {a.mfa
                            ? "Ganti kode pemulihan"
                            : "Aktifkan verifikasi"}
                        </button>
                      </>
                    )
                  )}
                </section>
              )}
              <button
                type="button"
                onClick={() => auth("logout")}
                disabled={disabled}
              >
                Keluar
              </button>
            </>
          ) : (
            <>
              <p>Daftarkan passkey untuk membuka kembali pesanan dan toko.</p>
              {a.factorConfigured && (
                <section className="factor">
                  <label>
                    Kode verifikasi jika aktif
                    <input
                      type="password"
                      autoComplete="one-time-code"
                      maxLength={48}
                      value={code}
                      onChange={(e) => setCode(e.target.value.trim())}
                    />
                  </label>
                  <p>
                    Jika autentikator hilang, masukkan kode pemulihan di atas
                    dan masuk dengan passkey. Setelah itu, aktifkan kembali
                    verifikasi dua langkah.
                  </p>
                  <details>
                    <summary>Passkey hilang</summary>
                    <p>
                      Isi kode autentikator di atas dan kode pemulihan di bawah.
                      Passkey baru menggantikan yang lama dan menutup sesi lain.
                      Setelah masuk, buat kode pemulihan baru.
                    </p>
                    <label>
                      Kode pemulihan
                      <input
                        type="password"
                        autoComplete="off"
                        maxLength={48}
                        value={recovery}
                        onChange={(e) => setRecovery(e.target.value.trim())}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={
                        disabled ||
                        !/^\d{6}$/.test(code) ||
                        recovery.length !== 48
                      }
                      onClick={() => auth("recover")}
                    >
                      Ganti passkey yang hilang
                    </button>
                  </details>
                </section>
              )}
              <div className="actions">
                <button
                  type="button"
                  className="primary"
                  disabled={disabled}
                  onClick={() => auth("register")}
                >
                  Daftarkan passkey
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => auth("login")}
                >
                  Masuk dengan passkey
                </button>
              </div>
            </>
          )}
        </article>

        {a.verified && a.user_id && (
          <Regional key={a.user_id} user={a.user_id} online={online} />
        )}
        {a.role === "OWNER" && (
          <article>
            <Store aria-hidden="true" />
            <h2>{a.name}</h2>
            <p>
              Peninjauan internal ·{" "}
              {a.review
                ? {
                    APPROVED: "Disetujui",
                    PENDING: "Dalam antrean",
                    REVISION: "Perlu perbaikan",
                  }[a.review.state]
                : "Belum diajukan"}
            </p>
            <p>{a.review?.note}</p>
            {a.review?.attachment && (
              <a
                href={"/api/v1/attachments/" + a.review.attachment}
                target="_blank"
                rel="noreferrer"
              >
                Lihat lampiran
              </a>
            )}
            {a.verified && (
              <small>
                JPG atau PNG, maks. 1,5 MiB dan 12 MP. Gunakan data fiktif.
              </small>
            )}
            {a.verified && products.length > 0 && (
              <details>
                <summary>Foto katalog</summary>
                {form("photo", "Simpan foto")}
              </details>
            )}
            {!a.verified ? (
              <p>Aktifkan passkey untuk mengajukan toko.</p>
            ) : (
              (!a.review || a.review.state === "REVISION") && (
                <>
                  <small>Gunakan deskripsi fiktif tanpa data pribadi.</small>
                  {form("submit", "Ajukan peninjauan")}
                </>
              )
            )}
          </article>
        )}
      </div>

      {!!sales.length && (
        <article>
          <h2>Penjualan tunai · 7 hari</h2>
          <p>
            {amount(sales.reduce((n, s) => n + Number(s.amount), 0))} ·{" "}
            {sales.reduce((n, s) => n + s.receipts, 0)} struk · WIB
          </p>
          {sales.map((s) => (
            <div className="sales" key={s.label}>
              <small>{s.label}</small>
              <div>
                <div style={{ width: (100 * Number(s.amount)) / max + "%" }} />
              </div>
              <strong>{amount(Number(s.amount))}</strong>
            </div>
          ))}
        </article>
      )}

      {a.operator && (
        <>
          <article>
            <ShieldCheck aria-hidden="true" />
            <h2>Antrean peninjauan toko</h2>
            <p>Periksa deskripsi toko. Keputusan hanya untuk pilot lokal.</p>
            {!a.queue?.length && <p>Belum ada pengajuan.</p>}
            {a.queue?.map((r) => (
              <section className="subcard" key={r.id}>
                <h3>
                  {r.name} · {r.district}
                </h3>
                <p>{r.note}</p>
                {r.attached && (
                  <a
                    href={"/api/v1/attachments/" + r.id}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Buka lampiran
                  </a>
                )}
                {form("review", "Kirim keputusan", r.id)}
              </section>
            ))}
          </article>

          <article>
            <Gavel aria-hidden="true" />
            <h2>Mediasi sengketa pesanan ({a.disputes?.length ?? 0})</h2>
            <p>
              Operator independen menengahi komplain antara pembeli dan toko
              UMKM.
            </p>
            {!a.disputes?.length && <p>Tidak ada sengketa aktif saat ini.</p>}
            {a.disputes?.map((d) => (
              <section className="subcard" key={d.id}>
                <h3>
                  #{d.id.slice(0, 8)} · {d.store} ({d.district}) ·{" "}
                  {amount(d.total)}
                </h3>
                <p>{d.detail}</p>
                {d.dispute_reason && (
                  <small className="block-meta">
                    Komplain pembeli: {d.dispute_reason}
                  </small>
                )}
                <label>
                  Catatan mediasi operator
                  <input
                    type="text"
                    maxLength={200}
                    placeholder="Alasan keputusan mediasi"
                    value={disputeNotes[d.id] || ""}
                    onChange={(e) =>
                      setDisputeNotes({
                        ...disputeNotes,
                        [d.id]: e.target.value,
                      })
                    }
                  />
                </label>
                <div className="actions">
                  <button
                    type="button"
                    disabled={disabled || d.store_id === a.store_id}
                    onClick={() => mediateDispute(d.id, "refund")}
                  >
                    Kembalikan dana pembeli
                  </button>
                  <button
                    type="button"
                    className="primary"
                    disabled={disabled || d.store_id === a.store_id}
                    onClick={() => mediateDispute(d.id, "release")}
                  >
                    Teruskan dana ke penjual
                  </button>
                </div>
              </section>
            ))}
          </article>

          {!!a.districts?.length && (
            <article>
              <BarChart3 aria-hidden="true" />
              <h2>Pantauan ekonomi UMKM per kecamatan</h2>
              <div className="district-grid">
                {a.districts.map((d) => (
                  <div className="subcard" key={d.district}>
                    <strong>Kec. {d.district}</strong>
                    <small className="block-meta">
                      {d.stores} toko · {d.active_products} SKU aktif ·{" "}
                      {d.orders_count} transaksi
                    </small>
                    <strong>{amount(d.gmv_total)}</strong>
                    {d.disputed_count > 0 && (
                      <small className="block-meta">
                        {d.disputed_count} sengketa aktif
                      </small>
                    )}
                  </div>
                ))}
              </div>
              {!!a.licensedStores?.length && (
                <details>
                  <summary>Masa berlaku izin OSS toko terdaftar</summary>
                  {a.licensedStores.map((st) => (
                    <div className="row wrap-row line" key={st.id}>
                      <div>
                        <strong>
                          #{st.id} {st.name}
                        </strong>{" "}
                        · {st.district}
                        <br />
                        <small>
                          Tenggat:{" "}
                          {new Date(st.license_deadline).toLocaleDateString(
                            "id-ID",
                          )}{" "}
                          · Review: {st.review_state || "Belum diajukan"}
                        </small>
                      </div>
                      {st.id !== a.store_id && (
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => renewLicense(st.id)}
                        >
                          Perpanjang +6 bln
                        </button>
                      )}
                    </div>
                  ))}
                </details>
              )}
            </article>
          )}

          <article>
            <Server aria-hidden="true" />
            <h2>Status lingkungan & provider</h2>
            {a.providers ? (
              <div className="district-grid">
                <div className="subcard">
                  <strong>Lingkungan</strong>
                  <small className="block-meta">{a.providers.env}</small>
                </div>
                <div className="subcard">
                  <strong>Pembayaran</strong>
                  <small className="block-meta">
                    {a.providers.dokuWebhookReady
                      ? "DOKU Sandbox aktif"
                      : "Simulasi lokal (webhook fail-closed 503)"}
                  </small>
                </div>
                <div className="subcard">
                  <strong>WhatsApp & ekspedisi</strong>
                  <small className="block-meta">
                    {a.providers.whatsappReady
                      ? "WhatsApp Cloud"
                      : "Outbox lokal"}{" "}
                    ·{" "}
                    {a.providers.shippingReady
                      ? "Kurir sandbox"
                      : "Resi simulasi lokal"}
                  </small>
                </div>
                <div className="subcard">
                  <strong>Rilis publik</strong>
                  <small className="block-meta">
                    {a.providers.publicReleaseReady
                      ? "Siap"
                      : "Belum siap (mode pilot)"}
                  </small>
                </div>
              </div>
            ) : (
              <p>Status provider belum tersedia.</p>
            )}
            <AuditPanel
              scope="all"
              online={online}
              title="Audit lintas toko (Operator)"
              loadLabel="Muat audit lintas toko"
            />
          </article>
        </>
      )}
    </div>
  );
}

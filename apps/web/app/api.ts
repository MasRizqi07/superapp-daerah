export async function request<T = unknown>(
  path: string,
  body?: unknown,
  key?: string,
  signal?: AbortSignal,
): Promise<T> {
  const timeout = AbortSignal.timeout(12000);
  try {
    const res = await fetch("/api/v1/" + path, {
      cache: "no-store",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      ...(body !== undefined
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
    if (!res.headers.get("content-type")?.includes("application/json"))
      throw new Error("Layanan belum tersedia. Coba lagi.");
    const data = await res.json();
    if (!res.ok)
      throw new Error(
        typeof data?.message === "string"
          ? data.message
          : "Gagal memproses permintaan.",
      );
    return data;
  } catch (error) {
    if (timeout.aborted)
      throw new Error("Waktu tunggu habis. Coba lagi dengan data yang sama.");
    if (error instanceof TypeError)
      throw new Error("Tidak dapat terhubung ke server.");
    throw error;
  }
}

// Persist only an opaque digest and the retry key, never the delivery or payout details.
export async function sendOnce(
  path: "checkout" | "merchant" | "regional",
  user: string | undefined,
  body: unknown,
) {
  if (!user) throw new Error("Sesi belum siap. Muat ulang halaman.");
  const bytes = new TextEncoder().encode(JSON.stringify([user, path, body]));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const slot =
    "pasarloka:retry:" +
    Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
  let key: string;
  try {
    key = localStorage.getItem(slot) ?? crypto.randomUUID();
    localStorage.setItem(slot, key);
  } catch {
    throw new Error(
      "Aktifkan penyimpanan browser agar transaksi dapat dicoba ulang dengan aman.",
    );
  }
  await request(path, body, key);
  localStorage.removeItem(slot);
}

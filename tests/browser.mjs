import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const project = process.env.PILOT_TEST_PROJECT;
if (project && !/^pasarloka-test-[a-f0-9]{32}$/.test(project))
  throw Error("Invalid test project");
const base = project ? "http://localhost:3212" : "http://localhost:3210";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const ctx = await browser.newContext({
    viewport: { width: 1300, height: 880 },
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(12000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  await p.goto(base);
  await p.getByText("Kopi Arabika Ijen").waitFor();
  await p.screenshot({ path: ".local/desktop.png" });
  await p.setViewportSize({ width: 375, height: 812 });
  await p.screenshot({ path: ".local/mobile.png" });
  assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  await click("Kasir");
  await p.getByLabel("Nama toko").fill("Kios Kemangi");
  await p.getByLabel("Kecamatan", { exact: true }).fill("Glagah");
  await click("Daftar toko");
  await p.getByText("Daftar toko berhasil").waitFor();
  for (const [name, value] of Object.entries({
    name: "Serai Wangi",
    unit: "100 g",
    price: 10000,
    bulk: 9000,
    min: 3,
    stock: 20,
  })) {
    await p
      .locator(
        'details:has(summary:text-is("Produk & stok")) input[name="' +
          name +
          '"]',
      )
      .fill(String(value));
  }
  await click("Tambah produk");

  await p.getByRole("heading", { name: "Serai Wangi" }).waitFor();
  await p.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await ctx.setOffline(true);
  await click("Tambah Serai Wangi");
  await click("Draf 1");
  assert.ok(await p.getByText("Menunggu koneksi").isDisabled());
  await click("Tutup");
  await p.reload();
  await p.getByText("Kopi Arabika Ijen").waitFor();
  await click("Kasir");
  await click("Draf 1");
  await ctx.setOffline(false);
  await p.getByLabel("Tunai", { exact: true }).fill("20000");
  await click("Catat penjualan");
  await p.getByText(/Tunai lunas/).waitFor();
  await click("Pasar");
  await click("Tambah Kopi Arabika Ijen");
  await click("Tambah Keripik Pisang Agung");
  await click("Keranjang 2");
  await p.getByLabel("Pilih toko").selectOption("1");
  await p.getByText("Rp68.000", { exact: true }).last().waitFor();
  await click("Buat pesanan");
  await click("Simulasi bayar");
  await click("Konfirmasi diterima");
  await click("Ajukan komplain");
  await click("Simulasi refund");
  await p
    .getByText(/Dana dikembalikan/)
    .first()
    .waitFor();
  await click("Pasar");
  await click("Keranjang 1");
  await p.getByRole("dialog").getByText("Keripik Pisang Agung").waitFor();
  await click("Kosongkan toko ini");
  await click("Tutup");
  const other = await browser.newContext();
  const api = base + "/api/v1/";
  const headers = { "x-pilot": "local" };
  await other.request.post(api + "session", { headers, data: {} });
  assert.deepEqual(await (await other.request.get(api + "orders")).json(), []);
  const orders = await (await ctx.request.get(api + "orders")).json();
  assert.equal(
    (
      await other.request.post(api + "orders/" + orders[0].id + "/refund", {
        headers,
        data: {},
      })
    ).status(),
    409,
  );
  const bad = await other.request.post(api + "checkout", {
    headers: { ...headers, "idempotency-key": crypto.randomUUID() },
    data: {
      channel: "POS",
      items: [{ id: 1, qty: 1 }],
      expected: 68000,
      cash: 68000,
    },
  });
  assert.equal(bad.status(), 409);
  const staff = await other.newPage();
  staff.on("pageerror", (e) => errors.push(e.message));
  const openShop = async (page) => {
    await page.goto(base);
    await page.getByText("Kopi Arabika Ijen").waitFor();
    await page.getByRole("button", { name: "Kasir", exact: true }).click();
  };
  await openShop(p);
  const store = (await p.getByText(/Tim kasir/).innerText()).split("#")[1];
  await openShop(staff);
  await staff.getByText("Gabung sebagai kasir").click();
  await staff.getByLabel("Nama kasir").fill("Ayu");
  await staff.getByLabel("Nomor toko").fill(store);
  await staff.getByRole("button", { name: "Ajukan akses" }).click();
  await staff.getByText(/Permintaan untuk/).waitFor();
  await openShop(p);
  await p.getByText(/Tim kasir/).click();
  await click("Setujui kasir");
  await p.getByText("Setujui kasir berhasil").waitFor();
  await openShop(staff);
  await staff.getByText(/Akses kasir/).waitFor();
  assert.equal(await staff.getByText("Produk & stok").count(), 0);
  await staff.getByRole("button", { name: "Tambah Serai Wangi" }).click();
  await staff.getByRole("button", { name: "Draf 1" }).click();
  await staff.getByLabel("Tunai", { exact: true }).fill("10000");
  await staff.getByRole("button", { name: "Catat penjualan" }).click();
  await staff.getByText(/Tunai lunas/).waitFor();
  await p.getByLabel("Konfirmasi pencabutan").check();
  await click("Cabut akses");
  await p.getByText("Cabut akses berhasil").waitFor();
  await openShop(staff);
  await staff.getByText("Buka toko lokal").waitFor();
  async function enroll(page) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    await page.getByRole("button", { name: "Akun", exact: true }).click();
    await page.getByText("Daftarkan passkey", { exact: true }).click();
    await page
      .getByText("Passkey aktif", { exact: true })
      .waitFor({ timeout: 12000 });
  }
  await enroll(p);
  await p.getByLabel("Nama tampilan").fill("Pemilik Kemangi");
  await click("Simpan profil");
  await p.getByRole("heading", { name: "Pemilik Kemangi" }).waitFor();
  await p.getByLabel("Deskripsi usaha").fill("Hasil kebun lokal");
  await p.getByText("Foto katalog").click();
  await p.getByLabel("Foto produk (publik)").setInputFiles(".local/mobile.png");
  const upload = p.waitForResponse((r) => r.url().endsWith("/account"));
  await click("Simpan foto");
  assert.equal((await upload).status(), 201);
  const catalog = await (await other.request.get(api + "catalog")).json();
  const product = catalog.find((i) => i.name === "Serai Wangi");
  const photo = await other.request.get(api + "photos/" + product.photo);
  assert.equal(photo.status(), 200);
  assert.equal(photo.headers()["content-type"], "image/webp");
  await p
    .getByLabel("Lampiran contoh (privat)")
    .setInputFiles(".local/mobile.png");
  await click("Ajukan peninjauan");
  await p.getByText(/Dalam antrean/).waitFor();
  assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  const link = await p.getByText("Lihat lampiran").getAttribute("href");
  const url = new URL(link, api).href;
  assert.equal((await ctx.request.get(url)).status(), 200);
  assert.equal((await other.request.get(url)).status(), 404);
  await enroll(staff);
  const op = (
    await (
      await other.request.post(api + "session", { headers, data: {} })
    ).json()
  ).user_id;
  if (project)
    execFileSync("docker", [
      "compose",
      "-p",
      project,
      "exec",
      "-T",
      "api",
      "node",
      "scripts/operator.mjs",
      op,
      "grant",
    ]);
  else execFileSync(process.execPath, ["scripts/operator.mjs", op, "grant"]);
  await staff.reload();
  await staff.getByRole("button", { name: "Akun", exact: true }).click();
  assert.equal((await other.request.get(url)).status(), 200);
  await staff.getByLabel("Keputusan").selectOption("APPROVED");
  await staff.getByLabel("Catatan peninjau").fill("Deskripsi sesuai pilot");
  await staff.getByText("Kirim keputusan").click();
  await staff.getByText("Belum ada pengajuan.").waitFor();
  p.on("dialog", (dialog) => dialog.accept());
  await Promise.all([p.waitForEvent("load"), click("Keluar")]);
  await click("Akun");
  await Promise.all([p.waitForEvent("load"), click("Masuk dengan passkey")]);
  await click("Akun");
  await p.getByRole("heading", { name: "Pemilik Kemangi" }).waitFor();
  await p.getByText(/Peninjauan internal · Disetujui/).waitFor();
  await click("Pesanan");
  await p.getByRole("button", { name: "Struk" }).first().click();
  await p.getByText("PASARLOKA BANYUWANGI").waitFor();
  await p.getByLabel("Tutup struk").click();
  await click("Kasir");
  await p.getByText(/Shift laci kasir/).click();
  await p.getByLabel("Modal kas awal (Rp)").fill("50000");
  await click("Buka shift kasir");
  await p.getByText("Buka shift kasir berhasil").waitFor();
  await p.getByLabel("Uang fisik dihitung (Rp)").fill("50000");
  await click("Tutup shift kasir");
  await p.getByText("Tutup shift kasir berhasil").waitFor();
  await p.getByText("Riwayat 5 rekonsiliasi shift terakhir").waitFor();
  const csvRes = await ctx.request.get(api + "merchant/ledger.csv");
  assert.equal(csvRes.status(), 200);
  assert.ok((await csvRes.text()).includes("Waktu WIB"));
  assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  await other.close();
  assert.deepEqual(errors, []);
  console.log(
    "PASS receipt, POS shift, CSV ledger, photo and private attachment, passkey registration, logout, login, store approval, cashier approval, sale and revocation, responsive, offline draft persistence, checkout, payment, pickup, dispute, refund",
  );
} finally {
  await browser.close();
}

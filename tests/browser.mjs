import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const project = process.env.PILOT_TEST_PROJECT;
if (project && !/^pasarloka-test-[a-f0-9]{32}$/.test(project))
  throw Error("Invalid test project");
const base = project ? "http://localhost:3212" : "http://localhost:3210";
const browser = await chromium.launch({ channel: "chrome" });
function appCode(key, offset = 0) {
  const bits = Array.from(key, (c) =>
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"),
  ).join("");
  const secret = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const step = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + offset));
  const mac = createHmac("sha1", secret).update(step).digest();
  return String(
    (mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1000000,
  ).padStart(6, "0");
}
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
  const healthRes = await (
    await ctx.request.get(base + "/api/v1/health")
  ).json();
  assert.equal(healthRes.migration, "010");
  assert.equal(healthRes.providers.publicReleaseReady, false);
  const webhookRes = await ctx.request.post(base + "/api/v1/webhooks/doku", {
    data: {},
  });
  assert.equal(webhookRes.status(), 503);
  assert.equal((await ctx.request.get(base + "/api/v1/audit")).status(), 403);
  // Unauthenticated access checks across protected endpoints
  const anon = await browser.newContext();
  try {
    for (const ep of ["orders", "audit", "merchant/ledger.csv", "regional"]) {
      assert.equal(
        (await anon.request.get(base + "/api/v1/" + ep)).status(),
        403,
      );
    }
    for (const ep of ["checkout", "merchant", "account", "factors"]) {
      assert.equal(
        (
          await anon.request.post(base + "/api/v1/" + ep, {
            headers: { "x-pilot": "local" },
            data: {},
          })
        ).status(),
        403,
      );
    }
  } finally {
    await anon.close();
  }
  // Invalid query/payload validation checks
  assert.equal(
    (await ctx.request.get(base + "/api/v1/catalog/search?limit=999")).status(),
    422,
  );
  assert.equal(
    (await ctx.request.get(base + "/api/v1/orders?limit=999")).status(),
    422,
  );
  assert.equal(
    (
      await ctx.request.post(base + "/api/v1/checkout", {
        headers: {
          "x-pilot": "local",
          "idempotency-key": crypto.randomUUID(),
        },
        data: { channel: "ONLINE", items: [], expected: 0 },
      })
    ).status(),
    422,
  );
  // Verify exactly one <h1>, skip-link, anchor navigation + browser back button, and Mode Lite <h1>
  await p.getByText("Kopi Arabika Ijen").waitFor();
  assert.equal(await p.locator("h1").count(), 1);
  assert.equal(await p.locator("a.skip-link").count(), 1);
  await p.getByRole("link", { name: "Lihat produk hari ini" }).click();
  assert.ok(p.url().endsWith("#katalog"));
  await p.goBack();
  assert.ok(!p.url().endsWith("#katalog"));
  await click("Lite");
  assert.equal(await p.locator("h1").count(), 1);
  await click("Lite aktif");
  // Verify visible buttons meet >= 44px touch target height on mobile
  await p.setViewportSize({ width: 375, height: 812 });
  const undersized = await p.evaluate(() =>
    Array.from(document.querySelectorAll("button"))
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.height < 44;
      })
      .map((el) => [
        el.textContent?.trim(),
        Math.round(el.getBoundingClientRect().height),
      ]),
  );
  assert.deepEqual(undersized, []);
  await p.setViewportSize({ width: 1300, height: 880 });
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
  await p.getByLabel("Pre-order online").selectOption("14");
  await click("Tambah produk");

  await p.getByRole("heading", { name: "Serai Wangi" }).waitFor();
  await p.getByText(/Kelola & edit katalog/).click();
  const editDays = p.locator('.edit-grid select[name="preorderDays"]');
  assert.equal(await editDays.inputValue(), "14");
  await editDays.selectOption("30");
  await click("Simpan perubahan produk");
  await p.getByText("Simpan perubahan produk berhasil").waitFor();
  await p.getByText(/Kelola & edit katalog/).click();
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
  await staff.getByText("Status lingkungan & provider").waitFor();
  await staff.getByText("Audit lintas toko (Operator)").click();
  await staff.getByRole("button", { name: "Muat audit lintas toko" }).click();
  await staff.getByText(/Keputusan peninjauan toko/).waitFor();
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
  const buyer = await browser.newPage({
    viewport: { width: 375, height: 800 },
  });
  buyer.on("pageerror", (error) => errors.push(error.message));
  buyer.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await buyer.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text) => {
          window.copied = text;
        },
      },
    });
  });
  const buy = (name) => buyer.getByRole("button", { name, exact: true });
  await buyer.goto(base);
  await buy("Tambah Serai Wangi").waitFor();
  const timing = buyer.getByLabel("Pesanan berdasarkan waktu persiapan");
  await timing.selectOption("regular");
  assert.equal(await buy("Tambah Serai Wangi").count(), 0);
  await timing.selectOption("preorder");
  await buyer.getByText("Pre-order 30 hari", { exact: true }).waitFor();
  await buy("Lite").click();
  assert.equal(await buyer.locator(".product .pack").count(), 0);
  await buy("Lite aktif").click();
  await buyer.setViewportSize({ width: 320, height: 400 });
  await buyer.evaluate(() => {
    document.body.style.fontSize = "200%";
  });
  const search = buyer.getByLabel("Cari produk");
  await search.focus();
  await search.scrollIntoViewIfNeeded();
  assert.ok(
    await search.evaluate(
      (el) => el.getBoundingClientRect().bottom <= innerHeight,
    ),
  );
  assert.ok(
    await buyer
      .locator("#katalog")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await buyer.evaluate(() => {
    document.body.style.fontSize = "";
  });
  await buyer.setViewportSize({ width: 375, height: 800 });
  await buy("Tambah Serai Wangi").click();
  await buy("Keranjang 1").click();
  await buyer.getByRole("dialog").getByText("Pre-order 30 hari").waitFor();
  await buyer.getByLabel("Metode pengiriman").selectOption("COURIER");
  await buyer.getByLabel("Alamat pengantaran").fill("Alamat uji pengiriman");
  await buy("Buat pesanan").click();
  await buyer
    .getByRole("heading", { name: /Serai Wangi.*pre-order 30 hari/ })
    .waitFor();
  await buy("Struk").click();
  await buyer
    .getByRole("dialog")
    .getByText(/pre-order 30 hari/)
    .waitFor();
  await buy("Salin teks WA").click();
  await buyer.getByText("Struk disalin tanpa PIN.").waitFor();
  assert.match(await buyer.evaluate(() => window.copied), /pre-order 30 hari/);
  await buyer.keyboard.press("Escape");
  await buyer.getByText("Simulasi DOKU dan WhatsApp").click();
  await buy("Uji pembayaran ditolak").click();
  await buyer.getByText(/Simulasi pembayaran ditolak/).waitFor();
  await buy("Simulasi bayar").click();
  await buyer.getByText(/PIN Serah Terima/).waitFor();
  await openShop(p);
  await p.getByLabel("Kurir simulasi").selectOption("NATIONAL");
  await click("Buat resi simulasi");
  await p.getByText(/Resi simulasi NATIONAL/).waitFor();
  await p.getByText("Dompet escrow & pembukuan CSV").click();
  await p.getByText(/Rekonsiliasi lokal.*0 selisih/).waitFor();
  await p.getByText(/Riwayat audit toko/).click();
  await click("Muat riwayat audit");
  await p.getByText(/Resi pengiriman dibuat/).waitFor();
  assert.equal((await ctx.request.get(api + "audit?scope=all")).status(), 403);
  assert.equal((await ctx.request.get(api + "audit?limit=51")).status(), 422);
  assert.equal(
    (await ctx.request.get(api + "audit?scope=store")).status(),
    200,
  );
  assert.equal(
    (await other.request.get(api + "audit?scope=all")).status(),
    200,
  );
  assert.equal((await ctx.request.get(api + "audit?scope=all")).status(), 403);
  assert.equal((await ctx.request.get(api + "audit?limit=51")).status(), 422);
  assert.equal(
    (await ctx.request.get(api + "audit?scope=store")).status(),
    200,
  );
  assert.equal(
    (await other.request.get(api + "audit?scope=all")).status(),
    200,
  );
  await buy("Pasar").click();
  await buy("Pesanan").click();
  await buyer.getByText(/Resi simulasi NATIONAL/).waitFor();
  await buy("Simulasi refund").click();
  await buyer
    .getByText(/Dana dikembalikan/)
    .first()
    .waitFor();
  await enroll(buyer);
  await buyer.getByLabel("Jenis layanan").selectOption("JASTIP");
  await buyer.getByLabel("Rincian permintaan").fill("Titip belanja untuk uji");
  await buy("Ajukan permintaan").click();
  await buyer.getByText("Menunggu toko").waitFor();
  await click("Akun");
  await click("Terima permintaan");
  await p.getByText("Disetujui toko").waitFor();
  await buy("Muat ulang daftar").click();
  await buy("Konfirmasi selesai").click();
  await buyer.getByText("Selesai", { exact: true }).waitFor();
  await buy("Hubungkan autentikator").click();
  const secret = await buyer.locator(".factor code").innerText();
  await buyer
    .getByLabel("Kode autentikator", { exact: true })
    .fill(appCode(secret, -1));
  await buy("Aktifkan verifikasi").click();
  await buy("Saya sudah menyimpan kode").waitFor();
  const backup = await buyer.locator(".factor code").innerText();
  const session = async () =>
    (await buyer.request.post(api + "session", { headers, data: {} })).json();
  const original = await session();
  assert.equal(original.mfa, true);
  await buy("Saya sudah menyimpan kode").click();
  buyer.on("dialog", (d) => d.accept());
  await Promise.all([buyer.waitForEvent("load"), buy("Keluar").click()]);
  await buy("Akun").click();
  await buyer.getByText("Passkey hilang", { exact: true }).click();
  await buyer.getByLabel("Kode pemulihan", { exact: true }).fill(backup);
  await buyer.getByLabel("Kode verifikasi jika aktif").fill(appCode(secret));
  await Promise.all([
    buyer.waitForEvent("load"),
    buy("Ganti passkey yang hilang").click(),
  ]);
  assert.equal((await session()).user_id, original.user_id);
  assert.equal(
    (
      await buyer.request.post(api + "identity/options/recover", {
        headers,
        data: { recoveryCode: backup },
      })
    ).status(),
    409,
  );
  console.log(
    "PASS simulated decline, retry, national shipment, reconciliation, refund, Jastip, TOTP activation, lost passkey recovery and replay rejection",
  );
  await buyer.close();
  console.log(
    "PASS pre-order 30 hari, filter, cart, checkout, history, receipt, copy, Escape",
  );
  const csvRes = await ctx.request.get(api + "merchant/ledger.csv");
  assert.equal(csvRes.status(), 200);
  assert.ok((await csvRes.text()).includes("Waktu WIB"));
  assert.equal(
    (await other.request.get(api + "merchant/ledger.csv")).status(),
    403,
  );
  // Verify single <h1> in Kasir, Pesanan, and Akun tabs
  for (const tab of ["Kasir", "Pesanan", "Akun"]) {
    await click(tab);
    assert.equal(await p.locator("h1").count(), 1, "Expected 1 h1 on " + tab);
  }
  await p.reload();
  await p.getByText("Kopi Arabika Ijen").waitFor();
  assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  await other.close();
  assert.deepEqual(errors, []);
  console.log(
    "PASS receipt, POS shift, CSV ledger, photo and private attachment, passkey registration, logout, login, store approval, cashier approval, sale and revocation, responsive, offline draft persistence, checkout, payment, pickup, dispute, refund",
  );
} finally {
  await browser.close();
}

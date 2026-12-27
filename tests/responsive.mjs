import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "playwright";

const base = "http://localhost:3210";
const widths = [320, 360, 375, 430, 480, 768, 1024, 1440];
for (const engine of [chromium, firefox, webkit]) {
  const browser = await engine.launch(
    engine === chromium ? { channel: "chrome" } : {},
  );
  const errors = [];
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on("pageerror", (e) => errors.push(e.message));
    const button = (name) => page.getByRole("button", { name, exact: true });
    async function checkLayout(label) {
      for (const width of widths) {
        await page.setViewportSize({ width, height: 860 });
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve()),
              ),
            ),
        );
        const overflow = await page.evaluate(() =>
          Array.from(
            document.querySelectorAll(
              "html,article,dialog[open],.filter-bar,.filter-controls,.counter,header,main",
            ),
          )
            .filter(
              (el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1,
            )
            .map((el) => [
              el.className || el.tagName,
              el.scrollWidth,
              el.clientWidth,
            ]),
        );
        assert.deepEqual(
          overflow,
          [],
          engine.name() +
            " " +
            label +
            " " +
            width +
            " " +
            JSON.stringify(overflow),
        );
        if (engine === chromium && [320, 768, 1440].includes(width)) {
          await page.screenshot({
            path: ".local/" + label + "-" + width + ".png",
          });
        }
      }
    }

    if (engine === chromium) {
      await page.addInitScript(() => {
        Object.defineProperty(window, "indexedDB", { value: undefined });
        Object.defineProperty(navigator, "clipboard", {
          value: {
            writeText: async (text) => {
              window.receiptText = text;
            },
          },
        });
      });
      await page.route(
        "**/api/v1/catalog",
        (route) =>
          route.fulfill({
            status: 503,
            contentType: "text/plain",
            body: "offline",
          }),
        { times: 1 },
      );
    }
    await page.goto(base);
    if (engine === chromium) {
      await page.getByText(/Draf tidak tersimpan/).waitFor();
      await button("Coba lagi").click();
    }
    await button("Tambah Kopi Arabika Ijen").waitFor();
    await checkLayout("pasar");
    await page.setViewportSize({ width: 320, height: 480 });
    const timing = page.getByLabel("Pesanan berdasarkan waktu persiapan");
    await timing.selectOption("preorder");
    await page.getByText("Tidak ada produk yang cocok").waitFor();
    await button("Reset filter").press("Enter");
    assert.equal(await timing.inputValue(), "all");
    await button("Minuman").press("Space");
    await button("Stok tersedia").press("Space");
    await page.keyboard.press("Tab");
    assert.ok(
      await timing.evaluate(
        (el) =>
          document.activeElement === el &&
          getComputedStyle(el.parentElement).outlineStyle === "solid",
      ),
    );
    await button("Reset filter").click();
    await page.getByLabel("Urutkan produk").selectOption("desc");
    await button("Reset filter").click();
    for (const category of ["Hasil bumi", "Camilan", "Semua"])
      await button(category).click();
    await buyAndRemove();
    async function buyAndRemove() {
      await button("Tambah Kopi Arabika Ijen").click();
      await button("Kurangi Kopi Arabika Ijen").click();
      await button("Keranjang 0").waitFor();
    }
    await page.getByLabel("Urutkan produk").selectOption("asc");
    assert.equal(
      await page.locator(".product h3").first().innerText(),
      "Keripik Pisang Agung",
    );
    await button("Stok tersedia").click();
    await page.getByLabel("Cari produk").fill("tidak ditemukan");
    await button("Tampilkan semua").click();
    await button("Tambah Kopi Arabika Ijen").click();
    await button("Keranjang 1").click();
    await page.getByLabel("Metode pengiriman").selectOption("COURIER");
    await page.getByLabel("Kecamatan tujuan").selectOption("Licin");
    assert.ok(await button("Buat pesanan").isDisabled());
    await page.getByLabel("Alamat pengantaran").fill("Dusun Uji Nomor 2");
    await page.getByLabel("Metode pembayaran").selectOption("VA");
    await page.getByText("Rp76.000", { exact: true }).last().waitFor();
    await checkLayout("kurir");
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await button("Keranjang 1").click();
    if (engine === chromium) {
      await page.route(
        "**/api/v1/checkout",
        async (route) => {
          const res = await route.fetch();
          assert.equal(res.status(), 201);
          await route.abort("failed");
        },
        { times: 1 },
      );
      await button("Buat pesanan").click();
      await page.getByRole("dialog").getByRole("alert").waitFor();
      const slots = await page.evaluate(() => Object.keys(localStorage));
      assert.ok(
        slots.some((key) => /^pasarloka:retry:[0-9a-f]{64}$/.test(key)),
      );
      assert.ok(slots.every((key) => !key.includes("Dusun Uji")));
    }
    await button("Buat pesanan").click();
    await page.getByText(/Sisa waktu bayar/).waitFor();
    await button("Simulasi bayar").click();
    await page.locator(".pin-inline").waitFor();
    await checkLayout("pesanan");
    await button("Struk").click();
    await page.getByRole("dialog").waitFor();
    assert.equal(
      await page
        .getByRole("dialog")
        .getByText(/PIN Serah Terima/i)
        .count(),
      0,
    );
    if (engine === chromium) {
      await button("Salin teks WA").click();
      await page.getByText("Struk disalin tanpa PIN.").waitFor();
      const text = await page.evaluate(() => window.receiptText);
      assert.ok(
        text.includes("Rp76.000") &&
          !text.includes("PIN") &&
          !text.includes("Dusun Uji"),
      );
      const contrast = await button("Cetak struk").evaluate((el) => {
        function luminance(color) {
          const channels = color
            .match(/\d+/g)
            .map((v) => Number(v) / 255)
            .map((v) =>
              v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
            );
          return (
            channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
          );
        }
        const style = getComputedStyle(el);
        return (
          (luminance(style.color) + 0.05) /
          (luminance(style.backgroundColor) + 0.05)
        );
      });
      assert.ok(contrast >= 4.5);
    }
    await checkLayout("struk");
    await button("Tutup struk").click();
    await button("Konfirmasi diterima").click();
    await page.getByText(/Komplain hingga/).waitFor();
    await page.getByLabel(/Catatan komplain/).fill("ab");
    assert.ok(await button("Ajukan komplain").isDisabled());
    await page.getByLabel(/Catatan komplain/).fill("Kemasan rusak");
    await button("Ajukan komplain").click();
    await page
      .getByText(/Dalam sengketa/)
      .first()
      .waitFor();
    await button("Sengketa").click();
    await page.getByText(/Alasan komplain/).waitFor();
    if (engine === chromium) {
      const api = base + "/api/v1/";
      const orders = await (await context.request.get(api + "orders")).json();
      assert.equal(orders.length, 1);
      assert.equal(orders[0].pickup_code, null);
      assert.equal(
        (await context.request.get(api + "orders?limit=51")).status(),
        422,
      );
      for (let n = 0; n < 10; n++) {
        const res = await context.request.post(api + "checkout", {
          headers: {
            "x-pilot": "local",
            "idempotency-key": crypto.randomUUID(),
          },
          data: {
            channel: "ONLINE",
            items: [{ id: 1, qty: 1 }],
            expected: 68000,
          },
        });
        assert.equal(res.status(), 201);
      }
      await button("Semua").click();
      await button("Lebih lama").click();
      await page.getByText("Halaman 2").waitFor();
      await page.getByText(/Alasan komplain/).waitFor();
      await button("Lebih baru").click();
      await page.getByText("Halaman 1").waitFor();
      assert.equal(await page.getByRole("article").count(), 10);
    }
    await button("Kasir").click();
    await checkLayout("kasir");
    await button("Akun").click();
    await checkLayout("akun");
    assert.deepEqual(errors, []);
    console.log(
      "PASS",
      engine.name(),
      widths.join(","),
      "catalog, courier VA, order, receipt, dispute, cashier, account",
    );
  } finally {
    await browser.close();
  }
}

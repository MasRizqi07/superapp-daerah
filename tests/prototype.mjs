import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    baseURL: "http://localhost:3213",
    viewport: { width: 375, height: 812 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const products = page.locator(".product");
  await page.goto("http://localhost:3213");
  const health = await (await page.request.get("/api/v1/health")).json();
  assert.equal(health.migration, "010");
  assert.equal(health.providers.payment, "local_simulator");
  assert.equal(health.providers.publicReleaseReady, false);
  await button("Produk berikutnya").waitFor();
  assert.equal(await products.count(), 24);
  const first = await products.locator("h3").allTextContents();
  await button("Produk berikutnya").click();
  await page.getByText("Halaman 2", { exact: true }).waitFor();
  const second = await products.locator("h3").allTextContents();
  assert.ok(second.length > 0);
  assert.ok(second.every((name) => !first.includes(name)));
  await button("Produk sebelumnya").click();
  await page.getByText("Halaman 1", { exact: true }).waitFor();
  const search = page.getByLabel("Cari produk");
  await search.fill("Contoh panen");
  await page.getByText("20 produk ditampilkan").waitFor();
  await page.getByLabel("Urutkan produk").selectOption("desc");
  await products
    .first()
    .getByText("Contoh panen 20", { exact: true })
    .waitFor();
  await search.fill("Contoh panen 20");
  await page.getByText("1 produk ditampilkan", { exact: true }).waitFor();
  await button("Tambah Contoh panen 20").click();
  await button("Keranjang 1").click();
  await page.getByRole("dialog").getByText("Pre-order 7 hari").waitFor();
  await page.keyboard.press("Escape");
  await button("Kurangi Contoh panen 20").click();
  await button("Keranjang 0").waitFor();
  await button("Reset filter").click();
  await button("Produk berikutnya").waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: ".local/prototype-mobile.png" });
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.screenshot({ path: ".local/prototype-desktop.png" });
  await button("Akun").click();
  await page.getByText("Passkey hilang", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS prototype 010, pagination, search, sort, cart, MFA controls",
  );
} finally {
  await browser.close();
}

const cacheName = "pasarloka-shell-6";
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      const response = await fetch("/", { cache: "reload" });
      if (!response.ok) throw Error("Shell unavailable");
      const html = await response.clone().text();
      const paths = Array.from(
        html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+\.(?:css|js))"/g),
        (m) => m[1],
      );
      await cache.addAll([...new Set(paths)]);
      await cache.put("/", response);
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.delete("pasarloka-shell-3"),
      caches.delete("pasarloka-shell-4"),
      caches.delete("pasarloka-shell-5"),
    ]),
  ),
);
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (e.request.mode === "navigate" && url.pathname === "/")
    e.respondWith(
      fetch(e.request).catch(() => caches.match("/", { cacheName })),
    );
  else if (url.pathname.startsWith("/_next/static/"))
    e.respondWith(
      caches.match(e.request, { cacheName }).then((r) => r || fetch(e.request)),
    );
});

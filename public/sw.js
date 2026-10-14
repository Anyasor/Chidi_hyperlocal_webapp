/**
 * LocalPros · service worker
 *
 * The cache name is versioned so that activating a new SW purges every older
 * cache. Strategy is network-first: fresh assets are always preferred and the
 * cache is only a fallback when offline. (The previous cache-first strategy
 * could serve stale/broken CSS/JS forever, which made pages render "messy".)
 */
const CACHE = "localpros-shell-v2";

const CORE_ASSETS = [
  "./index.html",
  "./css/tokens.css",
  "./css/navbar.css",
  "./css/styles.css",
  "./js/core.js",
  "./js/nav.js",
  "./js/location.js",
  "./js/search.js",
  "./js/carousel.js",
  "./js/pwa.js",
  "./js/main.js",
  "./manifest.webmanifest",
  "./assets/icons/favicon.svg",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        Promise.all(
          CORE_ASSETS.map((url) =>
            cache.add(url).catch((err) => console.warn("[SW] skip", url, err.message))
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  // Only handle same-origin requests; let CDNs/fonts go straight to network.
  if (new URL(req.url).origin !== location.origin) return;

  // Network-first for everything, cache as an offline fallback.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((hit) => {
          if (hit) return hit;
          if (req.mode === "navigate") return caches.match("./index.html");
          return Response.error();
        })
      )
  );
});

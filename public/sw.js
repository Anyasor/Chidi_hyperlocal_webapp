/**
 * LocalPros · service worker
 *
 * Caching is restricted to a fixed allowlist of static assets (CSS, JS,
 * vendored libraries, icons, manifest, offline page). Responses from dynamic
 * routes — including every page that renders authenticated HTML — are NEVER
 * stored, so a logout (or an expired session) can never be served a cached
 * private page.
 *
 * The cache name is versioned: bumping it makes the activate handler purge
 * every older cache. Strategy for allowlisted assets is network-first with a
 * cache fallback for offline use.
 */
const CACHE = "localpros-static-v3";
const OFFLINE_URL = "/offline.html";

// Explicit allowlist — only these are precached. Keep in sync with the
// static prefixes below.
const PRECACHE = [
  "/css/tokens.css",
  "/css/navbar.css",
  "/css/styles.css",
  "/manifest.webmanifest",
  "/js/core.js",
  "/js/nav.js",
  "/js/location.js",
  "/js/search.js",
  "/js/carousel.js",
  "/js/pwa.js",
  "/js/main.js",
  "/vendor/bootstrap/bootstrap.min.css",
  "/vendor/bootstrap/bootstrap.bundle.min.js",
  "/vendor/inter/inter.css",
  "/assets/icons/favicon.svg",
  "/assets/icons/icon-192.png",
  "/assets/icons/icon-512.png",
  OFFLINE_URL,
];

// Any same-origin GET under these prefixes is a cacheable static asset.
const STATIC_PREFIXES = ["/css/", "/js/", "/vendor/", "/assets/"];

function isCacheableAsset(pathname) {
  return (
    pathname === "/manifest.webmanifest" ||
    pathname === OFFLINE_URL ||
    STATIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        Promise.all(
          PRECACHE.map((url) =>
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
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

// Allow the page to wipe all cached assets on logout.
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "CLEAR_CACHES") {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
    );
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 1) Navigations: always hit the network. Never cache HTML — pages may be
  //    authenticated/personalised. Offline falls back to a static offline page.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(() =>
        caches.match(OFFLINE_URL).then((hit) => hit || Response.error())
      )
    );
    return;
  }

  // 2) Everything not on the static allowlist is network-only (no caching).
  if (!isCacheableAsset(url.pathname)) return;

  // 3) Allowlisted static assets: network-first, cache as an offline fallback.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || Response.error()))
  );
});

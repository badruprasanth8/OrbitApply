/* resume-scan service worker — deliberately honest about what it is.
 *
 * The app is server-backed: every meaningful operation hits the same-origin
 * API. This worker therefore NEVER caches /api/ or /docs responses and does
 * not pretend an offline mode exists. Its two real jobs:
 *   1. installability — a service worker is required for the pwa install prompt
 *   2. fast repeat loads — static assets are cache-first, page navigations
 *      are network-first with a cached-shell fallback so a flaky connection
 *      still opens the shell (which then honestly reports the backend as
 *      unreachable through the existing offline banner)
 */
const SHELL_CACHE = 'rs-shell-v1';
const STATIC_CACHE = 'rs-static-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(['/'])).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== STATIC_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;
  // never cache api or docs — live data must never serve stale
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/docs')) return;

  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put('/', copy));
          return res;
        })
        .catch(() => caches.match('/').then((cached) => cached || Response.error())),
    );
    return;
  }

  // static assets: cache-first, then network and backfill
  if (/\.(js|css|png|jpg|jpeg|svg|woff2?|wasm|webp)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(event.request).then((cached) => cached || fetch(event.request).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(STATIC_CACHE).then((cache) => cache.put(event.request, copy));
        }
        return res;
      })),
    );
  }
});

// resume-scan service worker — deliberately minimal.
// The app is server-backed (same-origin API), so this worker does NOT pretend
// the app works offline: it exists for installability (PWA) and fast repeat
// loads of static assets. API traffic always goes to the network.
const CACHE = 'resume-scan-static-v1';
const SHELL = ['./'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // Only evict OUR older static caches — other caches on this origin are not
      // ours to delete (e.g. the transformers.js cache holding the downloaded
      // dictation model, which would otherwise need a fresh multi-MB download).
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith('resume-scan-static-') && key !== CACHE).map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/docs')) return; // always fresh

  if (event.request.mode === 'navigate') {
    // Network-first for pages: fresh when the server is reachable, cached shell otherwise.
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put('./', copy));
          return response;
        })
        .catch(() => caches.match('./').then((hit) => hit || Response.error())),
    );
    return;
  }

  // Fingerprinted assets (bundler output under static/ carries content hashes in
  // the file name) are immutable — cache-first is safe and makes repeat loads fast.
  // Everything else (wasm binaries, icons, manifest) is NOT fingerprinted: a cached
  // copy would go stale forever after an upgrade, so go network-first with the
  // cache only as an offline fallback.
  const fingerprinted = url.pathname.includes('/static/');
  if (!fingerprinted) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => caches.match(event.request).then((hit) => hit || Response.error())),
    );
    return;
  }
  event.respondWith(
    caches.match(event.request).then((hit) => hit || fetch(event.request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy));
      }
      return response;
    })),
  );
});

// Offline support: cache the app files, serve from cache, refresh in the background.
const PREFIX = 'cricket-darts-';
const CACHE = PREFIX + 'v5';
const LEGACY_CACHE = 'cricket-v1'; // name used by the first release
const FILES = [
  './',
  'index.html',
  'styles.css',
  'app.js',
  'camera.js',
  'manifest.webmanifest',
  'favicon.ico',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(FILES).then(() => c.add('icons/icon.svg').catch(() => {}))) // logo is optional
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // Only remove this app's old caches; other apps may share the origin.
      .then((keys) => Promise.all(keys.filter((k) => (k.startsWith(PREFIX) || k === LEGACY_CACHE) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const cachedPromise = caches.match(event.request, { ignoreSearch: true });
  // Fetch fresh copy and store it; kept alive with waitUntil so the write finishes
  // even when the cached response is returned first.
  const networkPromise = fetch(event.request).then(async (res) => {
    if (res && res.ok && new URL(event.request.url).origin === location.origin) {
      const copy = res.clone(); // clone before the original body can be consumed
      try {
        const cache = await caches.open(CACHE);
        await cache.put(event.request, copy);
      } catch (e) {
        // Caching is optional (e.g. storage full); still return the network response.
      }
    }
    return res;
  });
  event.waitUntil(networkPromise.catch(() => {}));
  event.respondWith(
    cachedPromise.then((cached) => cached || networkPromise.catch(() => cached))
  );
});

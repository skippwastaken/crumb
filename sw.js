// Makes the app open instantly and offline. Files are served from the cache and refreshed
// in the background, so a new version shows up the next time the app is opened.

const CACHE = 'crumb';
const FILES = [
  './', 'manifest.webmanifest', 'css/app.css', 'data/foods.json',
  'js/app.js', 'js/dom.js', 'js/foods.js', 'js/nutrition.js', 'js/photo.js', 'js/progress.js', 'js/scanner.js', 'js/store.js',
  'vendor/zxing-reader.js', 'vendor/zxing_reader.wasm', 'icons/icon-180.png', 'icons/icon-192.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Food lookups go straight to the network; the app keeps the foods you use in its own storage.
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(e.request, { ignoreSearch: true });
    const fresh = fetch(e.request.url, { cache: 'no-cache' }).then(async (res) => {
      if (res.ok) await cache.put(e.request, res.clone());
      return res;
    });
    if (!cached) return fresh;
    e.waitUntil(fresh.catch(() => {}));
    return cached;
  })());
});

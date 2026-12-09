// Offline support. Everything the app needs is precached on install.
// Requests go network-first so a new deploy shows up immediately when online,
// and fall back to the cache when offline.
const CACHE = 'onebase-0.8.0'; // keep in step with VERSION in js/version.js
const FILES = [
  './',
  'index.html',
  'styles.css',
  'manifest.webmanifest',
  'js/app.js',
  'js/version.js',
  'js/theme.js',
  'js/db.js',
  'js/seed.js',
  'js/spec.js',
  'js/render.js',
  'js/timers.js',
  'js/expr.js',
  'js/rows.js',
  'js/agent.js',
  'js/chat.js',
  'js/tools.js',
  'js/free-chat.js',
  'js/import.js',
  'js/import-store.js',
  'js/import-ai.js',
  'js/import-photo.js',
  'js/ai-consent.js',
  'js/ai-prices.js',
  'js/lock.js',
  'js/recipes.js',
  'js/lint.js',
  'js/specdiff.js',
  'js/gaps.js',
  'js/drafts.js',
  'js/feedback.js',
  'js/feedback-config.js',
  'js/ai-config.js',
  'js/gallery.js',
  'vendor/sql-wasm.js',
  'vendor/sql-wasm.wasm',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'fonts/instrument-sans-latin-400-normal.woff2',
  'fonts/instrument-sans-latin-500-normal.woff2',
  'fonts/instrument-sans-latin-600-normal.woff2',
  'fonts/instrument-sans-latin-700-normal.woff2',
  'fonts/geist-mono-latin-400-normal.woff2',
  'fonts/geist-mono-latin-500-normal.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html')))
  );
});

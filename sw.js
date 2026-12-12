// Offline support. Everything the app needs is precached on install.
// Requests go network-first so a new deploy shows up immediately when online,
// and fall back to the cache when offline.
const CACHE = 'onebase-0.18.4'; // keep in step with VERSION in js/version.js
importScripts('js/share-core.js'); // Android share target (L6): the pure part, js/share-core.js (sets self.OneBaseShare)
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
  'js/toolkit.js',
  'js/values.js',
  'js/tags.js',
  'js/tag-input.js',
  'js/render-toolkit.js',
  'js/render-model.js',
  'js/times.js',
  'js/data-shapes.js',
  'js/derived.js',
  'js/render-data.js',
  'js/render-insight.js',
  'js/open-app.js',
  'js/components.js',
  'js/timers.js',
  'js/expr.js',
  'js/rows.js',
  'js/agent.js',
  'js/chat.js',
  'js/tools.js',
  'js/insight.js',
  'js/free-chat.js',
  'js/unified.js',
  'js/import.js',
  'js/import-store.js',
  'js/import-ai.js',
  'js/import-photo.js',
  'js/look.js',
  'js/agent-fab.js',
  'js/fab-colors.js',
  'js/share-core.js',
  'js/ai-consent.js',
  'js/ai-prices.js',
  'js/lock.js',
  'js/recipes.js',
  'js/examples.js',
  'js/lint.js',
  'js/specdiff.js',
  'js/edit-guard.js',
  'js/gaps.js',
  'js/drafts.js',
  'js/feedback.js',
  'js/feedback-config.js',
  'js/ai-config.js',
  'js/gallery.js',
  'js/starters.js',
  'js/base.js',
  'js/base-data.js',
  'js/my-base.js',
  'js/ai-usage.js',
  'js/tester.js', // TEMPORARY (remove before launch)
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
  // Something shared to OneBase from another Android app (manifest share_target): keep it on the device, open the app on it.
  if (self.OneBaseShare.isShareRequest(req, self.registration.scope)) {
    e.respondWith(self.OneBaseShare.handleSharePost(req, { save: self.OneBaseShare.saveShare, scope: self.registration.scope }));
    return;
  }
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

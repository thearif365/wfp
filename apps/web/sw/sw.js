/* The app on the phone without internet (Phase 5). Built into dist/sw.js by the plugin in vite.config.ts, which fills in FILES and VERSION.
 *  - The pages of the app are kept on the phone when it is installed, so it opens without internet.
 *  - The API is never kept here: what a timekeeper needs offline is kept by the app itself (src/lib/offline.ts), per person.
 *  - A new version is kept as soon as it is out; the old one is removed. */
const VERSION = '__VERSION__';
const FILES = __FILES__;
const CACHE = `wfp-app-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', ...FILES])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('wfp-app-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/health')) return;
  // A page of the app: the newest from the server, or the one kept here when there is no connection.
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(() => caches.match('/', { cacheName: CACHE }).then((r) => r ?? Response.error())));
    return;
  }
  // Files of the app never change under the same name: the kept one first.
  event.respondWith(caches.match(req, { cacheName: CACHE }).then((kept) => kept ?? fetch(req)));
});

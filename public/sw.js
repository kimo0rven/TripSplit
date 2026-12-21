// TripSplit PWA Service Worker — caches the app shell & hashed Expo assets
// so iOS "Add to Home Screen" users can launch and use cached data offline.

const CACHE_NAME = 'tripsplit-shell-v10';
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/j.html',
  '/manifest.json',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png',
];

const HASHED_ASSET_RE = /^\/(_expo\/static\/|assets\/)/i;
const STATIC_ASSET_RE = /\.(?:js|css|ttf|otf|woff2?|png|jpg|jpeg|webp|svg|ico)$/i;

const safeCachePut = (key, response) =>
  caches
    .open(CACHE_NAME)
    .then((cache) => cache.put(key, response))
    .catch(() => undefined);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Let Firebase, Supabase, and any other cross-origin requests pass straight through.
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/sw.js') return;

  // Navigation requests (HTML pages): network-first so updates arrive immediately,
  // falling back to cached /index.html (or /j.html) when offline.
  if (request.mode === 'navigate') {
    const isInvite = url.pathname === '/j' || url.pathname === '/j.html';
    const fallbackKey = isInvite ? '/j.html' : '/index.html';
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            event.waitUntil(safeCachePut(fallbackKey, response.clone()));
          }
          return response;
        })
        .catch(() =>
          caches
            .match(fallbackKey)
            .then((cached) => cached || caches.match('/index.html'))
            .then(
              (cached) =>
                cached ||
                new Response('TripSplit is offline. Reconnect and refresh to load the app.', {
                  status: 503,
                  headers: { 'content-type': 'text/plain; charset=utf-8' },
                }),
            ),
        ),
    );
    return;
  }

  // Immutable hashed Expo bundles & fonts: cache-first for instant offline launch.
  if (HASHED_ASSET_RE.test(url.pathname)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request)
            .then((response) => {
              if (response.ok) {
                event.waitUntil(safeCachePut(request, response.clone()));
              }
              return response;
            })
            .catch(() => new Response('', { status: 503 })),
      ),
    );
    return;
  }

  // Unhashed icons/assets: stale-while-revalidate so updates aren't stuck forever.
  if (STATIC_ASSET_RE.test(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const fetched = fetch(request)
          .then((response) => {
            if (response.ok) {
              event.waitUntil(safeCachePut(request, response.clone()));
            }
            return response;
          })
          .catch(() => cached || new Response('', { status: 503 }));
        return cached || fetched;
      }),
    );
  }
});

// TripSplit PWA Service Worker — caches the app shell & hashed Expo assets
// so iOS "Add to Home Screen" users can launch and use cached data offline.

const CACHE_NAME = 'tripsplit-shell-v1';
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png',
];

const STATIC_ASSET_RE =
  /^\/(_expo\/static\/|assets\/)|(\.(?:js|css|ttf|otf|woff2?|png|jpg|jpeg|webp|svg|ico))$/i;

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

  // Navigation requests (HTML pages): network-first so updates arrive immediately,
  // falling back to cached /index.html (or /j.html) when offline.
  if (request.mode === 'navigate') {
    const isInvite = url.pathname === '/j' || url.pathname === '/j.html';
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(isInvite ? '/j.html' : '/index.html', copy);
            });
          }
          return response;
        })
        .catch(() => caches.match(isInvite ? '/j.html' : '/index.html')),
    );
    return;
  }

  // Hashed static bundles, fonts, and icons: cache-first for instant offline launch.
  if (STATIC_ASSET_RE.test(url.pathname)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
  }
});

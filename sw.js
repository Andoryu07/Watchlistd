// Service worker: keeps the app usable offline.
// App files are served stale-while-revalidate (updates show on next launch),
// posters are cached on first view, API requests always go to the network.

const VERSION = 'v58';
const APP_CACHE = `app-${VERSION}`;
const IMG_CACHE = 'images';
const IMG_CACHE_LIMIT = 600;

const APP_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './css/motion.css',
  './css/responsive.css',
  './css/hq.css',
  './css/watchlistd.css',
  './js/achievements.js',
  './js/app.js',
  './js/backup.js',
  './js/stats.js',
  './js/api.js',
  './js/catalog.js',
  './js/imdb.js',
  './js/components/stickers.js',
  './js/components/addtolist.js',
  './js/components/follow.js',
  './js/components/bell.js',
  './js/notify.js',
  './js/updates.js',
  './js/components/episodelog.js',
  './js/seasons.js',
  './js/imdbindex.js',
  './js/imdbmovies.js',
  './js/components/rate.js',
  './js/views/notifications.js',
  './js/wrapped.js',
  './js/views/wrapped.js',
  './js/components/wrappedcard.js',
  './js/components/sharecard.js',
  './js/components/addmissing.js',
  './js/lists.js',
  './js/planner.js',
  './js/cinema.js',
  './js/cinemawatch.js',
  './js/components/plan.js',
  './js/components/picktitle.js',
  './js/components/ring.js',
  './js/views/planner.js',
  './js/swipe.js',
  './js/sync.js',
  './js/components/synccard.js',
  './js/views/syncsetup.js',
  './js/vendor/qrcode.js',
  './js/vendor/jsqr.js',
  './js/components/qrscan.js',
  './icons/shortcut-search.png',
  './icons/shortcut-diary.png',
  './icons/shortcut-watchlist.png',
  './js/views/lists.js',
  './js/views/list.js',
  './js/db.js',
  './js/letterboxd.js',
  './js/media.js',
  './js/motion.js',
  './js/ui.js',
  './js/theme.js',
  './js/native.js',
  './js/utils.js',
  './js/components/activity.js',
  './js/components/badge.js',
  './js/components/barchart.js',
  './js/components/continue.js',
  './js/components/offline.js',
  './js/components/detail.js',
  './js/components/graph.js',
  './js/components/libfilters.js',
  './js/components/log.js',
  './js/components/quick.js',
  './js/components/rating.js',
  './js/components/unlock.js',
  './js/views/achievements.js',
  './js/views/diary.js',
  './js/views/genre.js',
  './js/views/import.js',
  './js/views/library.js',
  './js/views/movie.js',
  './js/views/person.js',
  './js/views/search.js',
  './js/views/settings.js',
  './js/views/show.js',
  './js/views/stats.js',
  './js/views/watchlist.js',
  './icons/icon.svg',
  './fonts/bricolage-grotesque-latin-standard-normal.woff2',
  './fonts/bricolage-grotesque-latin-ext-standard-normal.woff2',
  './fonts/jetbrains-mono-latin-500-normal.woff2',
  './fonts/jetbrains-mono-latin-700-normal.woff2',
  './fonts/jetbrains-mono-latin-ext-500-normal.woff2',
  './fonts/jetbrains-mono-latin-ext-700-normal.woff2',
  './icons/maskable.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

const IMAGE_HOSTS = ['image.tmdb.org', 'static.tvmaze.com'];
// Registered with ?native=1 inside the Android app, whose files ship in the APK.
const NATIVE = new URL(self.location.href).searchParams.has('native');

self.addEventListener('install', (event) => {
  // cache: 'reload' bypasses the HTTP cache so a new version is fetched fresh.
  event.waitUntil(
    (NATIVE ? Promise.resolve() : caches.open(APP_CACHE)
      .then((c) => c.addAll(APP_FILES.map((url) => new Request(url, { cache: 'reload' })))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('app-') && k !== APP_CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function trimCache(name, limit) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - limit; i++) await cache.delete(keys[i]);
}

async function cacheFirstImage(request) {
  // Also finds images saved for offline use from Settings ('images-saved').
  const hit = await caches.match(request.url);
  if (hit) return hit;
  const cache = await caches.open(IMG_CACHE);
  const res = await fetch(request);
  if (res.ok || res.type === 'opaque') {
    cache.put(request, res.clone()).then(() => trimCache(IMG_CACHE, IMG_CACHE_LIMIT));
  }
  return res;
}

async function staleWhileRevalidate(event) {
  const cache = await caches.open(APP_CACHE);
  const hit = await cache.match(event.request, { ignoreSearch: true });
  const network = fetch(event.request)
    .then((res) => {
      if (res.ok) cache.put(event.request, res.clone());
      return res;
    })
    .catch(() => null);
  if (hit) {
    event.waitUntil(network);
    return hit;
  }
  const res = await network;
  if (res) return res;
  // Offline navigation to an unknown URL: fall back to the shell.
  if (event.request.mode === 'navigate') return cache.match('./index.html');
  return Response.error();
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (IMAGE_HOSTS.includes(url.hostname)) {
    event.respondWith(cacheFirstImage(request));
  } else if (url.origin === self.location.origin && !NATIVE) {
    event.respondWith(staleWhileRevalidate(event));
  }
  // Everything else (metadata APIs) goes straight to the network.
});

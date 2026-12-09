const CACHE_NAME = 'dimsum-go-mentai-v12';
const ASSETS = [
  './',
  './index.html',
  './admin/',
  './admin/index.html',
  './styles.css',
  './config.js',
  './db.js',
  './app.js',
  './manifest.json',
  './img/icon-192.png',
  './img/icon-512.png',
  './img/menu-1.webp',
  './img/menu-2.webp',
  './img/menu-3.webp',
  './img/menu-4.webp',
  './img/menu-5.webp'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith(self.location.origin)) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

const CACHE_NAME = 'dimsum-go-mentai-v15';
const ASSETS = [
  './',
  './index.html',
  './admin/',
  './admin/index.html',
  './styles.css?v=15',
  './config.js',
  './db.js',
  './app.js?v=15',
  './manifest.json',
  './img/icon-192.png',
  './img/icon-512.png',
  './img/brand-logo.webp',
  './img/menu-mentai-ori.webp',
  './img/menu-mentai-topping.webp',
  './img/menu-keju-lumer.webp',
  './img/menu-big-party.webp',
  './img/menu-dimsum-tart.webp',
  './img/menu-dimsum-tower.webp',
  './img/menu-addon.webp'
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
      .catch(() => caches.match(req, { ignoreSearch: true }))
  );
});

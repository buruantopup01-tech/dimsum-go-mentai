const CACHE_NAME = 'dimsum-go-mentai-v17';
const ASSETS = [
  './',
  './index.html',
  './admin/',
  './admin/index.html',
  './admin.html',
  './styles.css?v=17',
  './config.js',
  './staff-config.js?v=17',
  './db.js',
  './app.js?v=17',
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

  const url = new URL(req.url);
  const networkPromise = fetch(req).then((res) => {
    if (res && res.ok && res.type === 'basic') {
      const copy = res.clone();
      event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {})
      );
    }
    return res;
  });

  event.respondWith(
    networkPromise.catch(async () => {
      const cached = await caches.match(req, { ignoreSearch: true });
      if (cached) return cached;
      if (req.mode === 'navigate') {
        if (url.pathname.endsWith('/admin') || url.pathname.endsWith('/admin/')) {
          return (await caches.match('./admin/index.html')) || (await caches.match('./admin.html'));
        }
        if (url.pathname.endsWith('/admin.html')) {
          return (await caches.match('./admin.html')) || (await caches.match('./admin/index.html'));
        }
        return caches.match('./index.html');
      }
      return Response.error();
    })
  );
});

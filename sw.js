// TCG Hub service worker: app works offline, API data network-first, images cache-first.
const SHELL = 'tcghub-shell-v49', API = 'tcghub-api-v1', IMG = 'tcghub-img-v1';
const FILES = ['./', 'index.html', 'app.js?v=124', 'shop.js?v=10', 'manifest.json', 'data/collectr-jp.json', 'icon.svg', 'icon-192.png', 'icon-512.png'];
const API_HOSTS = ['api.tcgdex.net', 'api.lorcast.com', 'optcgapi.com'];

self.addEventListener('install', e => { e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  const keep = [SHELL, API, IMG];
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => !keep.includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {            // app files: network first (fresh updates), cache when offline
    e.respondWith(fetch(req).then(r => { if (r.ok) { const cl = r.clone(); caches.open(SHELL).then(c => c.put(req, cl)); } return r; }).catch(() => caches.match(req)));
  } else if (API_HOSTS.includes(url.hostname) && req.destination !== 'image') {   // data: network first
    e.respondWith(fetch(req).then(r => { if (r.ok) { const cl = r.clone(); caches.open(API).then(c => c.put(req, cl)); } return r; }).catch(() => caches.match(req)));
  } else if (req.destination === 'image') {        // card images: cache first
    e.respondWith(caches.open(IMG).then(c => c.match(req.url).then(hit => hit || fetch(req).then(r => { c.put(req.url, r.clone()); return r; }).catch(() => hit))));
  }
});

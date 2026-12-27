/* NoBogeys service worker: opens with no signal, serves saved satellite tiles.
   - App files: network first (so new versions arrive), cached copy when offline.
   - Esri satellite tiles: cache first, shared with js/storage.js ('nb-tiles-v1'),
     so every tile you've seen on the course is there next time, signal or not.
   - Everything else (GolfKit API, fonts) passes straight through.
   Bump VERSION when shipping so old app-file caches are dropped. */
const VERSION = 'nb-app-v6.0.0';
const TILE_CACHE = 'nb-tiles-v1';
const SHELL = ['./', './index.html', './css/app.css', './js/core.js', './js/storage.js', './js/map.js', './js/dispersion.js', './js/voice.js', './js/app.js',
  './manifest.webmanifest', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png'];
const TILE_RE = /^https:\/\/server\.arcgisonline\.com\/ArcGIS\/rest\/services\/World_Imagery\/MapServer\/tile\//;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(k => k.startsWith('nb-app-') && k !== VERSION).map(k => caches.delete(k))
  )).then(() => self.clients.claim()));
});

function timeout(ms) { return new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms)); }

async function appFile(req) {
  const cache = await caches.open(VERSION);
  try {
    const res = await Promise.race([fetch(req), timeout(1500)]);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (_) {
    const hit = await cache.match(req, { ignoreSearch: true }) ||
      (req.mode === 'navigate' ? await cache.match('./index.html') : null);
    return hit || new Response('Offline', { status: 503, statusText: 'Offline' });
  }
}

async function tile(req) {
  const url = req.url;
  const cache = await caches.open(TILE_CACHE);
  const hit = await cache.match(url);
  if (hit) return hit;
  try {
    // Re-request with CORS so the stored copy is readable (and not a padded opaque entry).
    const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (res.ok) cache.put(url, res.clone());
    return res;
  } catch (_) {
    try { return await fetch(req); } catch (e) { return new Response('', { status: 504 }); }
  }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (TILE_RE.test(req.url)) { e.respondWith(tile(req)); return; }
  const u = new URL(req.url);
  if (u.origin === self.location.origin) { e.respondWith(appFile(req)); return; }
  // other origins: let the browser handle it
});

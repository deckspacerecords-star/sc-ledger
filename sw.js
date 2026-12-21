// Offline support. App files: network first (always the newest version when
// online), falling back to the saved copy. API data: served from the saved copy
// while it is fresh, refreshed from the network when it is not, and served at
// any age when the network is unreachable.
const SHELL = 'scl-shell-v1';
const DATA = 'scl-data-v1';
const FILES = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-180.png',
  ...['app', 'api', 'util', 'trade', 'catalog', 'mining', 'loadouts', 'fps', 'favs', 'missions', 'craft', 'compare', 'links', 'move', 'decor'].map((f) => `js/${f}.js`)];
const API = ['api.uexcorp.space', 'api.star-citizen.wiki'];
const PRICE_TTL = 15 * 60e3;        // live prices
const STATIC_TTL = 12 * 3600e3;     // ship stats, blueprints, missions, locations
const MAX_DATA = 700;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => Promise.all(FILES.map((f) => c.add(new Request(f, { cache: 'no-cache' })).catch(() => {})))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('scl-') && k !== SHELL && k !== DATA).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms));

async function shell(req) {
  const cache = await caches.open(SHELL);
  const saved = await cache.match(req, { ignoreSearch: true });
  try {
    const res = await Promise.race([fetch(req.url, { cache: 'no-cache' }), ...(saved ? [timeout(4000)] : [])]);
    if (res.ok) cache.put(req.url.split('?')[0], res.clone());
    return res;
  } catch (err) {
    if (saved) return saved;
    throw err;
  }
}

const stamp = (res, extra) => {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(extra)) h.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
};

async function prune(cache) {
  const keys = await cache.keys();
  if (keys.length > MAX_DATA) await Promise.all(keys.slice(0, keys.length - MAX_DATA + 100).map((k) => cache.delete(k)));
}

async function data(req) {
  const cache = await caches.open(DATA);
  const saved = await cache.match(req.url);
  const at = saved ? Number(saved.headers.get('x-sw-time')) || 0 : 0;
  const ttl = /prices_all|refineries_yields|game_versions/.test(req.url) ? PRICE_TTL : STATIC_TTL;
  if (saved && req.cache !== 'reload' && Date.now() - at < ttl) return saved;
  try {
    const res = await Promise.race([fetch(req.url, { cache: 'no-store' }), ...(saved ? [timeout(15000)] : [])]);
    if (!res.ok) return saved && res.status >= 500 ? stamp(saved, { 'x-sw-offline': '1' }) : res;
    const now = String(Date.now());
    const copy = stamp(res.clone(), { 'x-sw-time': now });
    cache.put(req.url, copy).then(() => prune(cache)).catch(() => {});
    return stamp(res, { 'x-sw-time': now });
  } catch (err) {
    if (saved) return stamp(saved, { 'x-sw-offline': '1' });
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (API.includes(url.hostname)) e.respondWith(data(req));
  else if (url.origin === self.location.origin) e.respondWith(shell(req));
});

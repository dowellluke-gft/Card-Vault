/* Card Vault service worker — app-shell offline support.
 * Hashed Vite assets: cache-first. HTML + sealed/price data: network-first.
 * Leaves updateCheck.ts (fetch index.html?v=… with cache:'no-store') working. */

// Bump these when the install shell or caching policy changes so activate drops old caches.
// v8: drop shells that could still serve Classic Collection art jumbled by #26 number-matched fallbacks.
const SHELL = 'card-vault-shell-v8';
const ASSETS = 'card-vault-assets-v8';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL).then((cache) => cache.addAll(['./', './index.html', './manifest.webmanifest'])).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  const keep = new Set([SHELL, ASSETS]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !keep.has(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() =>
        self.clients.matchAll({ type: 'window' }).then((clients) => {
          for (const client of clients) client.postMessage({ type: 'CV_SW_ACTIVATED', shell: SHELL });
        }),
      ),
  );
});

// App can ask the waiting worker to activate immediately (update prompt).
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CV_SKIP_WAITING') self.skipWaiting();
});

function sameScope(url) {
  return url.origin === self.location.origin && url.href.startsWith(self.registration.scope);
}

function isHashedAsset(url) {
  // Vite emits content-hashed files under assets/ (e.g. index-AbC123.js).
  return url.pathname.includes('/assets/');
}

function isDataFile(url) {
  return /\/data\/(sealed|prices)\//.test(url.pathname);
}

function isLocalArt(url) {
  // Generated stand-in cards. Cache-first; bump ASSETS above when those files change.
  return url.pathname.includes('/art-pending/');
}

function isHtml(request, url) {
  return request.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('/') || request.headers.get('accept')?.includes('text/html');
}

async function networkFirst(request, cacheName, { ignoreSearch = false } = {}) {
  const cache = await caches.open(cacheName);
  try {
    const fresh = await fetch(request);
    if (fresh.ok) {
      // Store a clean URL copy for offline (drop cache-bust query from update checks).
      const storeReq = ignoreSearch ? new Request(request.url.split('?')[0], { credentials: request.credentials }) : request;
      cache.put(storeReq, fresh.clone()).catch(() => {});
    }
    return fresh;
  } catch {
    const cached = ignoreSearch
      ? await cache.match(request, { ignoreSearch: true })
      : await cache.match(request);
    if (cached) return cached;
    throw new Error('offline');
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const fresh = await fetch(request);
  if (fresh.ok) cache.put(request, fresh.clone()).catch(() => {});
  return fresh;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (!sameScope(url)) return;

  // Bypass SW cache for explicit no-store (updateCheck) — still network, then refresh shell cache.
  if (request.cache === 'no-store' || request.cache === 'reload') {
    event.respondWith(networkFirst(request, SHELL, { ignoreSearch: true }));
    return;
  }

  if (isLocalArt(url)) {
    event.respondWith(cacheFirst(request, ASSETS));
    return;
  }

  if (isDataFile(url)) {
    // Nightly sealed/price JSON — prefer network so deploys refresh prices.
    event.respondWith(networkFirst(request, SHELL));
    return;
  }

  if (isHashedAsset(url)) {
    event.respondWith(cacheFirst(request, ASSETS));
    return;
  }

  if (isHtml(request, url) || url.pathname.endsWith('manifest.webmanifest') || url.pathname.endsWith('sw.js')) {
    // Never cache-first the SW script itself via this handler for sw.js — allow updates.
    if (url.pathname.endsWith('sw.js')) return;
    event.respondWith(networkFirst(request, SHELL, { ignoreSearch: true }));
    return;
  }

  // Icons and other static public files: network-first with cache fallback.
  event.respondWith(networkFirst(request, SHELL));
});

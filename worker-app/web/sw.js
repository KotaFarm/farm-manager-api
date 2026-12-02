/* Kovana Farm service worker: opens the app with no signal and makes repeat
 * visits instant.
 *
 * scripts/build-sw.mjs copies this file to dist/sw.js after `expo export` and
 * fills in VERSION (changes on every deploy) and PRECACHE (index.html plus
 * the hashed JavaScript, fonts and images of that build).
 *
 * - Opening the app (a page navigation) is answered from this version's saved
 *   index.html, so it never waits on the network.
 * - Hashed files (/_expo/static, /assets) never change, so a saved copy is
 *   used whenever there is one, from any version; others are saved on first use.
 * - API calls and other sites are not touched: the app keeps its own copy
 *   of data (outbox and saved reads).
 * - A new deploy means a new sw.js. The browser checks it on every open; the
 *   new worker saves the new files (reusing unchanged ones), takes over, and
 *   the page reloads or offers "Update" (public/index.html).
 */
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;
const CACHE = `app-${VERSION}`;
const PREFIX = 'app-';

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await Promise.all(
        PRECACHE.map(async (url) => {
          // Hashed files saved by an earlier version are the same bytes: copy, don't download.
          const saved = immutable(new URL(url, self.location.origin)) && (await caches.match(url));
          const res = saved || (await fetch(url, { cache: 'no-cache' }));
          if (!res.ok) throw new Error(`${url}: ${res.status}`);
          await cache.put(url, res);
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Keep this version and the one before it: a page still running the
      // old version may load one of its screens after the switch.
      const names = (await caches.keys()).filter((n) => n.startsWith(PREFIX) && n !== CACHE);
      await Promise.all(names.slice(0, -1).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

/** Hashed build output: the name changes whenever the content does. */
function immutable(url) {
  return url.pathname.startsWith('/_expo/static/') || url.pathname.startsWith('/assets/');
}

async function appShell(request) {
  const cache = await caches.open(CACHE);
  const shell = await cache.match('/');
  if (shell) return shell;
  return fetch(request);
}

async function savedFirst(request) {
  const saved = await caches.match(request);
  if (saved) return saved;
  const res = await fetch(request);
  if (res.ok) {
    const copy = res.clone();
    await (await caches.open(CACHE)).put(request, copy);
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Plain pages beside the app (privacy.html) open as themselves, not as the app.
  if (request.mode === 'navigate' && !url.pathname.endsWith('.html')) return event.respondWith(appShell(request));
  if (immutable(url) || PRECACHE.includes(url.pathname)) return event.respondWith(savedFirst(request));
});

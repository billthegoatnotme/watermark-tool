/* Keeps the tool's own files so it opens with no signal once it has been loaded once. Network first, so a new
   version arrives as soon as there is a signal; the saved copy is only the fallback. Fonts are kept the first time
   they load. Video files never pass through here: they are blob links inside the page. */
const CACHE = 'watermark-tool-v2';
const SHELL = ['./', 'index.html', 'watermark-core.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const font = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!font && url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (font) {
      const saved = await cache.match(request);
      if (saved) return saved;
      try { const fresh = await fetch(request); cache.put(request, fresh.clone()); return fresh; }
      catch (error) { return new Response('', {status: 504}); }
    }
    try {
      // no-cache: ask the server whether the file changed, so a new version is never held back by the browser's own timer
      const fresh = await fetch(request, {cache: 'no-cache'});
      if (fresh.ok) cache.put(request, fresh.clone());
      return fresh;
    } catch (error) {
      const saved = await cache.match(request, {ignoreSearch: true});
      return saved || (request.mode === 'navigate' ? cache.match('index.html') : Response.error());
    }
  })());
});

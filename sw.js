/* Offline-first service worker: precaches the shell and every article. Live feed APIs pass through. */
self.window = self;
importScripts('js/data.js');
const VERSION = 'devstop-v7';
const SHELL = ['./', 'index.html', 'css/style.css', 'js/md.js', 'js/data.js', 'js/store.js', 'js/feed.js', 'js/app.js', 'js/listen.js', 'css/listen.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'vendor/mermaid.min.js'];
const CONTENT = [...self.DATA.papers.map(p => `content/papers/${p.id}.md`), ...self.DATA.posts.map(p => `content/blogs/${p.id}.md`), ...self.DATA.concepts.map(p => `content/concepts/${p.id}.md`), ...self.DATA.guides.map(p => `content/guides/${p.id}.md`)];
const STATIC_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com', 'cdn.jsdelivr.net'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(async c => { await c.addAll(SHELL); await Promise.allSettled(CONTENT.map(u => c.add(u))); }).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin === location.origin) {
    // Network-first: always serve the newest app code and content when online,
    // fall back to the cache only when offline. Prevents old JS running with new HTML.
    e.respondWith(caches.open(VERSION).then(async c => {
      try {
        const r = await fetch(e.request, { cache: 'no-cache' });
        if (r.ok) c.put(e.request, r.clone());
        return r;
      } catch (err) {
        return (await c.match(e.request)) || (await c.match(e.request, { ignoreSearch: true })) || Response.error();
      }
    }));
  } else if (STATIC_HOSTS.includes(url.hostname)) {
    e.respondWith(caches.open(VERSION).then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { c.put(e.request, r.clone()); return r; })));
  }
});

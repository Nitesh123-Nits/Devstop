/* Offline-first service worker: precaches the shell and every article. Live feed APIs pass through. */
self.window = self;
importScripts('js/data.js');
const VERSION = 'devstop-v4';
const SHELL = ['./', 'index.html', 'css/style.css', 'js/md.js', 'js/data.js', 'js/store.js', 'js/feed.js', 'js/app.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'vendor/mermaid.min.js'];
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
  if (url.origin === location.origin && url.pathname.endsWith('/data/radar.json')) {
    // network-first so new radar stories show up immediately; cached copy offline
    e.respondWith(caches.open(VERSION).then(c => fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => c.match(e.request, { ignoreSearch: true }))));
  } else if (url.origin === location.origin) {
    // stale-while-revalidate for our own files
    e.respondWith(caches.open(VERSION).then(async c => {
      const hit = await c.match(e.request, { ignoreSearch: true });
      const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    }));
  } else if (STATIC_HOSTS.includes(url.hostname)) {
    e.respondWith(caches.open(VERSION).then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { c.put(e.request, r.clone()); return r; })));
  }
});

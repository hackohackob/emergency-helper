// Пази приложението и видените снимки, за да се отваря и без интернет
const V = 'speshno-10', SHELL = ['/', '/app.js', '/app.css', '/app.webmanifest'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  const keep = u.pathname.startsWith('/photo/') || u.pathname.startsWith('/fonts/'), net = () => fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); } return r; });
  e.respondWith(keep ? caches.match(e.request).then(r => r || net()) : net().catch(() => caches.match(e.request).then(r => r || caches.match('/'))));
});

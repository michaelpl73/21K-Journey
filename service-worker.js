// Erst Netz (am 10-Minuten-Cache von GitHub Pages vorbei), dann Speicher: Updates kommen sofort an, ohne Internet läuft die gespeicherte Version.
const CACHE = 'laufbandcoach-1.5.1';
const FILES = ['./', 'index.html', 'app.css', 'app.js', 'engine.js', 'plan.js', 'treadmill.js', 'workouts.js', 'manifest.json', 'fonts/BigShoulders-Bold.ttf', 'fonts/InstrumentSans-Regular.ttf', 'fonts/InstrumentSans-Bold.ttf', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
// Nur eigene Speicher löschen: andere Apps teilen sich dieselbe Adresse
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith('laufbandcoach-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const r = await fetch(e.request, { cache: 'no-cache', signal: AbortSignal.timeout(4000) });
      if (r.ok) cache.put(e.request, r.clone());
      return r;
    } catch { return (await cache.match(e.request, { ignoreSearch: true })) || Response.error(); }
  })());
});

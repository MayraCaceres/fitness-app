/* Guarda la última versión de la app para abrirla sin internet (web, iPhone y APK). */
const CAJA = 'fitness-v1';
const BASE = ['./', 'config.js', 'nube.js', 'ejercicios.js', 'guiado.js'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CAJA).then(c => c.addAll(BASE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CAJA).map(x => caches.delete(x)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname.endsWith('.apk')) return;
  e.respondWith((async () => {
    const c = await caches.open(CAJA);
    const red = fetch(e.request).then(r => { if (r.ok && !r.redirected) c.put(e.request, r.clone()); return r; });
    red.catch(() => {});
    try {
      return await Promise.race([red, new Promise((_, no) => setTimeout(() => no(new Error('lento')), 5000))]);
    } catch (x) {
      return (await c.match(e.request, { ignoreSearch: true })) || red;
    }
  })());
});

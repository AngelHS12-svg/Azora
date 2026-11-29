const CACHE = 'ronda-app-v18';
const SHELL = ['./', './index.html', './ronda.css?v=18', './auth.css?v=18', './security.css?v=18', './client.css?v=18', './app.js?v=18', './db.js', './domain.js', './workspace.js', './vault.js', './auth-client.js', './access-view.js', './client-ui.js', './security-ui.js', './privacy-ui.js', './online-ui.js', './time.js', './manifest.webmanifest', './icons/icon.svg', './icons/icon-maskable.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png'];
const PUBLIC_ASSETS = new Set(SHELL.map(resource => new URL(resource, self.location.href).pathname));
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('ronda-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/reservar')) return;
  if (!PUBLIC_ASSETS.has(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(event.request);
      if (response.ok) await cache.put(event.request, response.clone());
      return response;
    } catch {
      return (await cache.match(event.request)) || (event.request.mode === 'navigate' ? await cache.match('./index.html') : new Response('Sin conexión', { status: 503 }));
    }
  })());
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async windows => {
    if (windows[0]) { await windows[0].focus(); windows[0].postMessage({ type: 'open-agenda' }); }
    else await self.clients.openWindow('./#agenda');
  }));
});
self.addEventListener('push', event => {
  let tag = 'azora-reminder';
  try { const payload = event.data?.json(); if (typeof payload?.tag === 'string' && /^[a-zA-Z0-9_-]{1,150}$/.test(payload.tag)) tag = payload.tag; } catch { /* Los avisos nunca incluyen datos del expediente. */ }
  event.waitUntil(self.registration.showNotification('Azora · Próxima consulta', { body: 'Tienes una consulta próxima. Abre tu agenda para ver los detalles.', icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag }));
});

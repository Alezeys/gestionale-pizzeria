// Pizza Planet - Service Worker
// Strategia: network-first per asset statici (HTML/CSS/JS/icone), network-only per /api/.
// Motivo: il gestionale deve vedere sempre dati freschi. Gli asset statici possono
// essere serviti da cache solo come fallback offline (raro in un gestionale).

const CACHE = 'pizzaplanet-v2';

self.addEventListener('install', (e) => {
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // API: mai cache

  e.respondWith(
    fetch(req)
      .then(res => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put(req, clone));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

// ==== PUSH NOTIFICATIONS ====
self.addEventListener('push', (event) => {
  let data = { title: 'Pizza Planet', body: 'Nuova notifica', url: '/', tag: 'pizzaplanet' };
  try {
    if (event.data) data = Object.assign(data, event.data.json());
  } catch (e) { console.warn('[push] payload non JSON', e); }
  const options = {
    body: data.body,
    icon: '/icons/icon.svg',
    badge: '/icons/icon.svg',
    tag: data.tag || 'pizzaplanet',
    renotify: true,
    requireInteraction: true,
    data: { url: data.url || '/' }
  };
  event.waitUntil(self.registration.showNotification(data.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windowClients => {
      for (const client of windowClients) {
        if (client.url.includes(url) && 'focus' in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});

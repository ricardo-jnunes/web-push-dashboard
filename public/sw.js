/* Service Worker — recebe Web Push e trata o clique na notificação. */

const DEFAULT_ICON = '/icons/icon-192.png';
// No Android o badge aparece na barra de status: deve ser monocromático (branco + transparência).
const DEFAULT_BADGE = '/icons/badge-96.png';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch {
      data = { body: event.data.text() };
    }
  }

  const title = data.title || 'Nova notificação';
  const url = new URL(data.url || '/', self.location.origin).href;

  // O Chrome exige que todo push exiba uma notificação; por isso sempre chamamos showNotification.
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      icon: data.icon || DEFAULT_ICON,
      badge: data.badge || DEFAULT_BADGE,
      data: { url },
      vibrate: [100, 50, 100],
      timestamp: Date.now(),
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || self.location.origin + '/';

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // Se já existe uma aba com essa URL, só foca nela.
      const existing = windows.find((c) => c.url === targetUrl);
      if (existing && 'focus' in existing) return existing.focus();
      return self.clients.openWindow(targetUrl);
    })(),
  );
});

// Se o navegador trocar a inscrição (rotação de chaves no push service), reenviamos ao servidor.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const res = await fetch('/api/config');
      const { vapidPublicKey } = await res.json();
      const padding = '='.repeat((4 - (vapidPublicKey.length % 4)) % 4);
      const raw = atob((vapidPublicKey + padding).replace(/-/g, '+').replace(/_/g, '/'));
      const key = Uint8Array.from(raw, (c) => c.charCodeAt(0));
      const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await fetch('/api/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: sub.toJSON() }),
      });
    })(),
  );
});

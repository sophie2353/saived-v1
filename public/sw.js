const SHELL_CACHE = 'saived-v1-shell-2027-02';
const DATA_CACHE = 'saived-v1-data-2027-02';

const APP_SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/css/styles.css',
  '/js/moods.js',
  '/js/app.js',
  '/icons/apple-touch-icon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-192.png',
  '/icons/icon-maskable-512.png',
  '/icons/badge-96.png'
];

// 1. Instalación: guarda el cascarón visual y los nuevos íconos PNG
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(APP_SHELL_ASSETS))
  );
  self.skipWaiting();
});

// 2. Activación: borra cachés viejos (incluidos los SVG anteriores)
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== SHELL_CACHE && key !== DATA_CACHE)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

// 3. Interceptación de red
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Ignorar esquemas externos (ej. extensiones del navegador)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // SEGURIDAD: nunca cachear rutas privadas ni peticiones con token biométrico
          if (
    url.pathname.startsWith('/api/admin/') ||
    url.pathname.startsWith('/api/push/') ||
    request.headers.has('Authorization')
  ) {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(
            JSON.stringify({ error: 'Sin conexión. Se requiere red para esta operación.' }),
            { status: 503, headers: { 'Content-Type': 'application/json' } }
          )
      )
    );
    return;
  }

  // Escrituras (registros, proteína, ropa, suscripciones push): solo red
  if (request.method !== 'GET') {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(
            JSON.stringify({
              error: 'Sin conexión a internet. Reconéctate para procesar esta operación.'
            }),
            { status: 503, headers: { 'Content-Type': 'application/json' } }
          )
      )
    );
    return;
  }

  // Datos públicos (/api/bootstrap): Network-First con respaldo offline para el código diario
  if (url.pathname === '/api/bootstrap') {
    event.respondWith(
      fetch(request)
        .then((networkRes) => {
          if (networkRes && networkRes.status === 200) {
            const clone = networkRes.clone();
            caches.open(DATA_CACHE).then((cache) => cache.put(request, clone));
          }
          return networkRes;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Estáticos (HTML, CSS, JS, PNG): Stale-While-Revalidate solo mismo origen
  event.respondWith(
    caches.match(request).then((cachedRes) => {
      const fetchPromise = fetch(request)
        .then((networkRes) => {
          if (
            networkRes &&
            networkRes.status === 200 &&
            networkRes.type === 'basic' &&
            url.origin === self.location.origin
          ) {
            const clone = networkRes.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, clone));
          }
          return networkRes;
        })
        .catch(() => cachedRes);

      return cachedRes || fetchPromise;
    })
  );
});

// 4. Notificaciones Push (Android Chrome + iOS Safari 16.4+ instalada en inicio)
self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const title = payload.title || 'SAIVED V1';
  const options = {
    body: payload.body || 'Tienes una actualización en tu pase o pedido.',
    icon: payload.icon || '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    tag: payload.tag || 'saived-alerta',
    renotify: Boolean(payload.renotify),
    vibrate: [120, 60, 120],
    data: {
      url: payload.url || '/?role=student'
    }
    // Nota: iOS ignora 'actions' y 'vibrate' sin lanzar error; Android los usa normal.
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

// 5. Al tocar la notificación: enfoca la app abierta o abre la pestaña indicada
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const rawUrl = (event.notification.data && event.notification.data.url) || '/';
  const targetUrl = new URL(rawUrl, self.location.origin);
  if (targetUrl.origin !== self.location.origin) {
    targetUrl.href = self.location.origin + '/';
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
          if ('navigate' in client) {
            client.navigate(targetUrl.href);
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl.href);
      }
    })
  );
});

const SHELL_CACHE = 'saived-v1-shell-2027-01';
const DATA_CACHE = 'saived-v1-data-2027-01';

const APP_SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/css/styles.css',
  '/js/moods.js',
  '/js/app.js',
  '/icons/icon-purple.svg',
  '/icons/icon-purple-maskable.svg',
  '/icons/icon-crimson.svg'
];

// 1. Instalación: guarda el cascarón visual Cristal 3D
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(APP_SHELL_ASSETS))
  );
  self.skipWaiting();
});

// 2. Activación: limpia cachés viejos al actualizar versión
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

  // Nunca cachear escrituras (registros, activación de proteína, pedidos de ropa)
  if (request.method !== 'GET') {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(
            JSON.stringify({
              error: 'Sin conexión a internet. Reconéctate para procesar esta operación.'
            }),
            {
              status: 503,
              headers: { 'Content-Type': 'application/json' }
            }
          )
      )
    );
    return;
  }

  // Datos de API (/api/bootstrap): Network-First con respaldo offline para el código diario
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(request)
        .then((networkRes) => {
          const clone = networkRes.clone();
          caches.open(DATA_CACHE).then((cache) => cache.put(request, clone));
          return networkRes;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Recursos estáticos (HTML, CSS, JS, SVG): Stale-While-Revalidate
  event.respondWith(
    caches.match(request).then((cachedRes) => {
      const fetchPromise = fetch(request)
        .then((networkRes) => {
          if (networkRes && networkRes.status === 200 && url.origin === self.location.origin) {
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

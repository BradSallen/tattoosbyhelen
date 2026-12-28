const CACHE_NAME = 'tbh-studio-shell-v3';
const STATIC_SHELL = [
  '/',
  '/manifest.webmanifest',
  '/icons/icon-180.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(STATIC_SHELL.map((url) => cache.add(url))),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept or cache live API calls or binary 3D models
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/models/')) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const isShellResource =
            STATIC_SHELL.includes(url.pathname) ||
            request.mode === 'navigate' ||
            url.pathname.startsWith('/icons/') ||
            url.pathname.startsWith('/assets/');
          if (isShellResource) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => {
              void cache.put(request, copy);
            });
          }
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === 'navigate') {
          const shellFallback = await caches.match('/');
          if (shellFallback) return shellFallback;
        }
        return new Response('Offline — please reconnect to reach Tattoos by Helen.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }),
  );
});

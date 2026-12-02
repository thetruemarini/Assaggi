/*
  Service worker di Assaggi tra amici.
  - Fa funzionare l'app anche senza connessione.
  - Quando sei online scarica SEMPRE la versione più recente dei file
    (ignorando la cache del browser e di GitHub Pages), così gli aggiornamenti arrivano subito.
  I dati (piatti e voti) non passano da qui: restano nel localStorage del telefono.
*/
const CACHE_NAME = 'assaggi-v3';
const APP_FILES = [
  './',
  './index.html',
  './styles.css?v=3',
  './app.js?v=3',
  './manifest.webmanifest',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_FILES.map(url => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())   // attiva subito la nuova versione
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(names => Promise.all(names.filter(n => n !== CACHE_NAME).map(n => caches.delete(n))))   // via le versioni vecchie
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const sameOrigin = new URL(request.url).origin === self.location.origin;
  event.respondWith(sameOrigin ? networkFirst(request) : cacheFirst(request));
});

/** File dell'app: prima la rete (senza cache HTTP), poi la copia salvata se sei offline. */
async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request.url, { cache: 'no-store' });
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch {
    return (await cache.match(request, { ignoreSearch: request.mode === 'navigate' }))
        ?? (await cache.match('./index.html'))
        ?? Response.error();
  }
}

/** Caratteri di Google Fonts: dalla copia salvata se c'è, altrimenti dalla rete. */
async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    cache.put(request, response.clone());
    return response;
  } catch {
    return Response.error();
  }
}

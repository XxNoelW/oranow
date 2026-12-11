/* Offline shell. Paths are relative to this file so GitHub Pages /oranow/ works. */
const CACHE = 'oranow-app-5';
const FILES = [
  './',
  './index.html',
  './app.html',
  './tokens.css',
  './components.css',
  './landing.css',
  './app.css',
  './strings.js',
  './icons.svg',
  './site.webmanifest',
  './js/config.js',
  './js/time.js',
  './js/model.js',
  './js/ics.js',
  './js/store.js',
  './js/i18n.js',
  './js/theme.js',
  './js/sync.js',
  './js/notify.js',
  './js/views.js',
  './js/planner.js',
  './js/app.js',
  './js/landing.js',
  './fonts/outfit-var.woff2',
  './fonts/fraunces-var.woff2',
  './icons/favicon-32.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const fresh = await fetch(request);
      if (fresh.ok) cache.put(request, fresh.clone());
      return fresh;
    } catch (error) {
      const cached = await cache.match(request) || await cache.match(url.pathname.endsWith('/') ? './index.html' : request);
      if (cached) return cached;
      if (request.mode === 'navigate') {
        const home = await cache.match('./index.html');
        if (home) return home;
      }
      throw error;
    }
  })());
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'notify' && self.registration.showNotification) {
    self.registration.showNotification(data.title, {
      body: data.body,
      tag: data.tag,
      icon: 'icons/icon-192.png'
    });
  }
});

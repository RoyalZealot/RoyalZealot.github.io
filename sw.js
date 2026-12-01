// KINETIC CAGE - offline support for the home-screen web app (iPhone / any browser).
// Network first (so updates on the web host show up straight away), falling back to the cached copy when offline.
'use strict';
const CACHE = 'kinetic-cage-1.1.3';
const FILES = [
  './', './index.html', './manifest.webmanifest',
  './js/math.js', './js/physics.js', './js/strikes.js', './js/style.js', './js/fighter.js', './js/grapple.js', './js/camera.js',
  './js/match.js', './js/ai.js', './js/audio.js', './js/input.js', './js/render.js', './js/ui.js', './js/screens.js', './js/game.js',
  './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000));
      const res = await Promise.race([fetch(req), timeout]);
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});

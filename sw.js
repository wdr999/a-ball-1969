// Offline support. Network first, so an updated copy is picked up as soon as
// there's a connection; the cache is the fallback when there isn't.
// not 'a-ball-...': the 1976 app, at the same address, clears every other cache by that name
var PREFIX = 'aball69-';
var CACHE = PREFIX + 'v10';
var FILES = ['./', './index.html', './manifest.webmanifest', './style.css', './data.js',
  './game.js', './stats.js', './tournament.js', './app.js', './icon-180.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(CACHE)
    .then(function (cache) {
      return cache.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); }));
    })
    .then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys()
    .then(function (keys) {
      // only this app's old caches: other apps may share the address
      return Promise.all(keys.filter(function (k) { return k.indexOf(PREFIX) === 0 && k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    })
    .then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (event) {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== location.origin) return;
  event.respondWith(fetch(event.request, { cache: 'no-cache' })
    .then(function (response) {
      if (response.ok) {
        var copy = response.clone();
        caches.open(CACHE).then(function (cache) { cache.put(event.request, copy); });
      }
      return response;
    })
    .catch(function () {
      return caches.match(event.request, { ignoreSearch: true });
    }));
});

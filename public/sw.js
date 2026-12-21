/* 仅缓存静态资源。导航断网时提示恢复连接，以便验证登录。 */
var LTRV_CACHE = 'ltrv-static-v18';
var LTRV_CACHEABLE = /^\/(wallpapers|icons)\//;
var LTRV_OFFLINE = '/offline-downloads.html';

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(LTRV_CACHE).then(function (cache) {
      return cache.add(new Request(LTRV_OFFLINE, { cache: 'reload' }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k.indexOf('ltrv-static-') === 0 && k !== LTRV_CACHE) return caches.delete(k);
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(function () {
      return caches.match(LTRV_OFFLINE).then(function (offline) {
        return offline || Response.error();
      });
    }));
    return;
  }
  if (!LTRV_CACHEABLE.test(url.pathname)) return;
  event.respondWith(
    caches.open(LTRV_CACHE).then(function (cache) {
      return cache.match(req).then(function (hit) {
        if (hit) return hit;
        return fetch(req).then(function (res) {
          if (res && res.ok && res.type === 'basic') {
            cache.put(req, res.clone()).catch(function () {});
          }
          return res;
        }).catch(function () {
          return hit || Response.error();
        });
      });
    })
  );
});

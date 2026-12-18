/* LibreTV 轻量 Service Worker：仅缓存静态壁纸与图标，其他请求全部走网络，避免缓存旧页面 */
var LTRV_CACHE = 'ltrv-static-v15';
var LTRV_CACHEABLE = /^\/(wallpapers|icons)\//;

self.addEventListener('install', function (event) {
  self.skipWaiting();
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
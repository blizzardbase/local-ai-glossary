/* Service worker. Precaches the whole shell AND the whole term database, so
   the glossary works with no signal at all after one online visit.

   Strategy:
     - navigations and the shell: cache first, revalidate in the background
     - /data/terms.json: cache first, revalidate in the background
     - /api/*: never cached, always network. Ask AI needs a
       connection by design.
*/

var CACHE_PREFIX = "glossary-v";
var VERSION = CACHE_PREFIX + "2";
var SHELL = [
  "/",
  "/index.html",
  "/styles.css",
  "/app.js",
  "/data/terms.json",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-180.png",
  "/icons/maskable-512.png"
];

self.addEventListener("install", function (ev) {
  ev.waitUntil(
    caches.open(VERSION).then(function (c) {
      // addAll fails the whole install if one file 404s. Add individually so a
      // single missing icon cannot leave the app with no offline copy at all.
      return Promise.all(SHELL.map(function (url) {
        return c.add(new Request(url, { cache: "reload" })).catch(function () { return null; });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (ev) {
  ev.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k.startsWith(CACHE_PREFIX) && k !== VERSION) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

function revalidate(request, cache) {
  return fetch(request).then(function (res) {
    if (res && res.ok && res.type !== "opaque") cache.put(request, res.clone());
    return res;
  });
}

self.addEventListener("fetch", function (ev) {
  var req = ev.request;
  if (req.method !== "GET") return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;
  if (SHELL.indexOf(url.pathname) === -1) return;

  if (req.mode === "navigate") {
    if (url.pathname !== "/" && url.pathname !== "/index.html") return;
    ev.respondWith(
      caches.open(VERSION).then(function (cache) {
        return cache.match("/index.html").then(function (hit) {
          var net = revalidate(new Request("/index.html", { cache: "reload" }), cache)
            .catch(function () { return hit; });
          return hit || net;
        });
      })
    );
    return;
  }

  ev.respondWith(
    caches.open(VERSION).then(function (cache) {
      return cache.match(req).then(function (hit) {
        var net = revalidate(req, cache).catch(function () { return hit; });
        return hit || net;
      });
    })
  );
});

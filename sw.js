// 앱 파일을 폰에 보관해서 데이터 없이도 열리게 한다.
// 앱을 고쳐서 다시 올릴 때마다 CACHE_VERSION을 올려야 폰에 새 버전이 들어간다.
const CACHE_VERSION = "v1";
const CACHE = `travel-${CACHE_VERSION}`;
const FILES = [
  "./",
  "./index.html",
  "./style.css",
  "./manifest.webmanifest",
  "./js/app.js",
  "./js/dates.js",
  "./js/store.js",
  "./js/storage.js",
  "./icons/icon-180.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("travel-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      if (req.mode === "navigate") return caches.match("./index.html").then((page) => page || fetch(req));
      return fetch(req);
    }),
  );
});

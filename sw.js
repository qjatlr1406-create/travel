// 앱 파일을 폰에 보관해서 데이터 없이도 열리게 한다.
// 앱을 고쳐서 다시 올릴 때마다 CACHE_VERSION을 올려야 폰에 새 버전이 들어간다.
const CACHE_VERSION = "v10";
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
  "./js/items.js",
  "./js/route.js",
  "./js/config.js",
  "./js/ui.js",
  "./js/weather.js",
  "./js/weatherView.js",
  "./js/mapPanel.js",
  "./js/placeSearch.js",
  "./js/towns.js",
  "./js/maps/google.js",
  "./js/timeWheel.js",
  "./js/rangeCalendar.js",
  "./js/dragSort.js",
  "./js/sync/merge.js",
  "./js/sync/state.js",
  "./js/sync/seal.js",
  "./js/sync/client.js",
  "./js/sync/view.js",
  "./icons/icon-180.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  // cache: "reload" = 브라우저에 남아 있는 옛 파일을 쓰지 않고 서버에서 새로 받는다
  // (GitHub Pages는 파일을 10분 동안 브라우저에 보관하라고 보내기 때문)
  const fresh = FILES.map((f) => new Request(f, { cache: "reload" }));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(fresh)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    // 규칙 R5: 이름이 정확히 travel-v<숫자>인 것만 지운다. travel-diary 같은 다른 앱 보관함은 건드리지 않는다.
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => /^travel-v\d+$/.test(k) && k !== CACHE).map((k) => caches.delete(k))))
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

// 《糖果消消樂 Candy Pop》Service Worker
// 策略：network-first（連線時永遠抓最新，離線時退回快取）
// 這樣改了 game.js 等檔案，使用者重開就會拿到新版，不會卡在舊版。
const CACHE = "candypop-v17";
const ASSETS = [
  "./",
  "./index.html",
  "./levels.js",
  "./game.js",
  "./manifest.webmanifest",
  "./art/menu-bg.webp",
  "./art/mascot.webp",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/icon-180.png",
  "./icons/favicon-32.png",
  "./audio/bgm_lobby.mp3",
  "./audio/bgm_game.mp3",
  "./audio/vo_1.mp3",
  "./audio/vo_2.mp3",
  "./audio/vo_3.mp3",
  "./audio/vo_4.mp3",
  "./audio/vo_5.mp3",
  "./audio/vo_6.mp3",
  "./audio/vo_sugar_crush.mp3",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// network-first：先打網路、成功就順手更新快取；失敗（離線）才用快取
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        return res;
      })
      .catch(() => caches.match(e.request).then((hit) => hit || caches.match("./index.html")))
  );
});

/* Podcast 闖關島 service worker
   - The page and the question packs are network-first: installed apps pick up new packs
     (data/packs.json) and new versions of the site as soon as they are online.
   - Icons and other static files are cache-first.
   - Offline, everything falls back to the last copy in the cache. */
const VERSION = "2026-12-12-25";
const STATIC = "pq-static-" + VERSION;
const DATA = "pq-data";
const SHELL = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "icons/icon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/maskable-512.png",
  "icons/apple-touch-icon.png",
  "icons/favicon-32.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC)
      .then((c) => c.addAll(SHELL))
      .then(() => caches.open(DATA))
      .then((c) => Promise.all(["data/packs.json", "data/similar.json"].map((u) => c.add(u).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("pq-static-") && k !== STATIC).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res && res.ok) cache.put(fallbackUrl || request, res.clone());
    return res;
  } catch (e) {
    const hit = (await cache.match(fallbackUrl || request, { ignoreSearch: true })) || (await caches.match(fallbackUrl || request, { ignoreSearch: true }));
    if (hit) return hit;
    throw e;
  }
}

async function cacheFirst(request) {
  const hit = await caches.match(request, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res && res.ok) (await caches.open(STATIC)).put(request, res.clone());
  return res;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Spotify, Formspree, fonts: straight to the network
  if (url.pathname.includes("/media/") || url.pathname.includes("/api/")) return; // 影片直接走網路（檔案大、要分段讀取）；/api/ 是每日提醒服務，不快取
  if (url.pathname.endsWith("/intro.html") || url.pathname.endsWith("/intro")) {
    // Cloudflare 會把 intro.html 轉成 /intro：兩種都要認，不然介紹頁會被當成 App 首頁存起來（離線時打開 App 會變介紹頁）
    // 介紹頁是另一頁：自己存一份，不能蓋掉 App 的 index.html 離線版
    event.respondWith(networkFirst(req, STATIC, "intro.html"));
  } else if (/\/stats(\.html)?$/.test(url.pathname)) {
    return; // 管理者的儀表板：不快取，直接走網路
  } else if (/\/privacy(\.html)?$/.test(url.pathname)) {
    event.respondWith(networkFirst(req, STATIC, "privacy.html")); // 另一頁：自己存一份，不能蓋掉 App 的 index.html 離線版
  } else if (req.mode === "navigate" || url.pathname.endsWith("/index.html")) {
    event.respondWith(networkFirst(req, STATIC, "index.html"));
  } else if (url.pathname.includes("/sync/")) {
    // 雲端同步程式：跟著 index.html 一起更新，不能用舊快取（不然新版 index.html 會配到舊的 Firebase 打包）
    event.respondWith(networkFirst(req, STATIC));
  } else if (url.pathname.includes("/data/")) {
    event.respondWith(networkFirst(req, DATA, "data/" + url.pathname.split("/data/")[1]));
  } else if (url.pathname.endsWith("/sw.js")) {
    return;
  } else {
    event.respondWith(cacheFirst(req));
  }
});

/* 每日蓋島提醒：Cloudflare Worker（push/）送來的 Web Push */
self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { body: event.data && event.data.text() }; }
  event.waitUntil(
    self.registration.showNotification(d.title || "Podcast 闖關島", {
      body: d.body || "小島在等你喔，今天聽一集嗎？🐶",
      icon: "icons/icon-192.png",
      badge: "icons/badge-96.png",
      tag: d.tag || "daily-island", // 島友訊息通知用「dm-對方」當 tag：同一個人的新通知會取代舊的
      renotify: !!d.tag,
      data: { url: d.url || "./#home" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "./#home", self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.registration.scope) && "focus" in c) {
          return c.focus().then((w) => (w && "navigate" in w ? w.navigate(url).catch(() => w) : w));
        }
      }
      return self.clients.openWindow(url);
    })
  );
});

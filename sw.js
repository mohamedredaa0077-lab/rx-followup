// يخلّي الأبلكيشن يفتح حتى من غير نت
const CACHE = "rx-followup-v4";
const FILES = ["./", "./index.html", "./app.js", "./icons.js", "./schedules.js", "./config.js", "./manifest.json", "./icon.svg"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});

// النت الأول، ولو مفيش نت ياخد النسخة المحفوظة
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  if (new URL(e.request.url).hostname.endsWith("supabase.co")) return; // البيانات دايمًا من النت
  e.respondWith(
    fetch(e.request).then(r => {
      const copy = r.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request))
  );
});

// لما يدوس على التنبيه يفتح الأبلكيشن
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window" }).then(list => {
    if (list.length) return list[0].focus();
    return self.clients.openWindow("./index.html");
  }));
});

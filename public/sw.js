const CACHE_NAME = "educ-ceb-bagre-v5";
const APP_SHELL = [
  "/",
  "/index.html",
  "/manifest.json",
  "/icon-192.png",
  "/icon-512.png",
  "/icon.svg"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith("educ-ceb-bagre-") && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", event => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("push", event => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (_) {
    payload = { title: "Educ'CEB Bagré", body: event.data ? event.data.text() : "" };
  }
  const title = payload.title || "Educ'CEB Bagré";
  const body = payload.body || "";
  const targetUrl = payload.url || (payload.data && payload.data.url) || "/";
  const tag = payload.tag || `educ-ceb-${Date.now()}`;
  const options = {
    body,
    icon: payload.icon || "/icon-192.png",
    badge: payload.badge || "/icon-192.png",
    tag,
    renotify: true,
    requireInteraction: true,
    data: {
      ...(payload.data && typeof payload.data === "object" ? payload.data : {}),
      url: targetUrl,
      notificationId: payload.notificationId || payload.id || (payload.data && payload.data.notificationId) || null
    },
    vibrate: [120, 60, 120]
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const notifData = event.notification && event.notification.data ? event.notification.data : {};
  const targetUrl = notifData.url || "/";
  const absoluteUrl = new URL(targetUrl, self.location.origin).href;
  event.waitUntil((async () => {
    const allClients = await clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of allClients) {
      const clientUrl = client.url || "";
      if (clientUrl.startsWith(self.location.origin)) {
        try { await client.focus(); } catch (_) {}
        try {
          client.postMessage({
            type: "NOTIFICATION_CLICK",
            url: absoluteUrl,
            notificationId: notifData.notificationId || null,
            payload: notifData
          });
        } catch (_) {}
        return;
      }
    }
    await clients.openWindow(absoluteUrl);
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Ne jamais intercepter ni mettre en cache les services Supabase (auth, API, storage, functions)
  if (/^\/(auth|rest|storage|functions|realtime)(\/|$)/.test(url.pathname)) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put("/index.html", copy));
          }
          return response;
        })
        .catch(() => caches.match("/index.html"))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;
      return fetch(request).then(response => {
        if (response.ok && response.type === "basic") {
          const clone = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, clone));
        }
        return response;
      });
    })
  );
});

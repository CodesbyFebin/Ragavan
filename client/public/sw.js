// Ragavan service worker.
//
// Two jobs:
//   1. offline app shell — the built page (HTML, JS, CSS, icons) is cached so
//      the app opens without a network. API responses (anything under /api/)
//      are NEVER cached: organizer data, transcripts and sessions stay
//      network-only, exactly as before.
//   2. push notifications for reminders.
//
// The shell is versioned; a new build replaces the old cache on activate.
const SHELL = "ragavan-shell-v1";
const shellUrl = (p) => new URL(p, self.registration.scope).href;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(SHELL);
      const index = await fetch(shellUrl("index.html"), { cache: "reload" });
      if (index.ok) {
        await cache.put(shellUrl("index.html"), index.clone());
        const html = await index.text();
        const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css|svg|png|ico|webmanifest))"/g)]
          .map((m) => m[1]).filter((p) => !/^(?:https?:)?\/\//.test(p));
        await Promise.all(assets.map((p) => cache.add(new URL(p, shellUrl("")).href).catch(() => {})));
      }
    } catch { /* first visit offline: nothing to cache yet */ }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith("ragavan-shell-") && k !== SHELL).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;           // other origins (API backend, model CDN) untouched
  if (url.pathname.includes("/api/")) return;                 // organizer, auth, voice, SSE: never cached

  if (req.mode === "navigate") {
    // Network first so a new deployment is picked up; cached shell when offline.
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        if (fresh.ok) {
          const cache = await caches.open(SHELL);
          cache.put(shellUrl("index.html"), fresh.clone()).catch(() => {});
        }
        return fresh;
      } catch {
        const cached = await caches.match(shellUrl("index.html"));
        return cached || Response.error();
      }
    })());
    return;
  }

  // Static assets: cache-first, filled on first use.
  event.respondWith((async () => {
    const cached = await caches.match(req, { ignoreSearch: true });
    if (cached) return cached;
    const fresh = await fetch(req);
    if (fresh.ok && (fresh.type === "basic" || fresh.type === "default")) {
      const cache = await caches.open(SHELL);
      cache.put(req, fresh.clone()).catch(() => {});
    }
    return fresh;
  })());
});

self.addEventListener("push", (event) => {
  let tag = "ragavan-reminder";
  try { const data = event.data?.json(); if (typeof data?.tag === "string" && /^ragavan-[a-z0-9-]{1,64}$/.test(data.tag)) tag = data.tag; } catch { /* default tag */ }
  event.waitUntil(self.registration.showNotification(tag === "ragavan-test" ? "Ragavan notification test" : "Ragavan reminder", { body: "Open Ragavan to view your organizer.", tag, icon: new URL("ragavan.svg", self.registration.scope).href }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const scope = self.registration.scope;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find((client) => client.url.startsWith(scope));
    if (existing) return existing.focus();
    return self.clients.openWindow(scope);
  })());
});

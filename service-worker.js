// Cachar bara appskalet (HTML/CSS/JS) så appen går att öppna offline.
// Rör ALDRIG anrop mot Supabase — de ska alltid gå via nätverket. Om de
// misslyckas är det appens egen offline-kö (IndexedDB, se app.js) som tar
// hand om det, inte service workern.

const CACHE_NAME = "installationsintyg-shell-v13";
const APP_SHELL = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./config.js",
  "./anlaggningar.js",
  "./beslut-parser.js",
  "./intyg-pdf.js",
  "./manifest.json",
  "./integritetspolicy.html",
  "./kom-igang.pdf",
  "./anvandarvillkor.html",
  "./pub-avtal.html",
  "./legal.css",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  if (url.hostname.endsWith("supabase.co")) return; // aldrig cacha API/Storage/Auth
  if (event.request.method !== "GET") return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      const network = fetch(event.request)
        .then((res) => {
          if (res && res.ok && url.origin === self.location.origin) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});

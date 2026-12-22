// Cachar bara appskalet (HTML/CSS/JS) så appen går att öppna offline.
// Rör ALDRIG anrop mot Supabase — de ska alltid gå via nätverket. Om de
// misslyckas är det appens egen offline-kö (IndexedDB, se app.js) som tar
// hand om det, inte service workern.

const CACHE_NAME = "installationsintyg-shell-v34";
const APP_SHELL = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./config.js",
  "./anlaggningar.js",
  "./beslut-parser.js",
  "./intyg-pdf.js",
  "./leverantorskopia.js",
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

  // Appens egna filer: nätet först, så att en uppdatering gäller direkt när man öppnar appen.
  // Saknas nät (eller svarar servern inte inom 4 s) används den sparade versionen.
  if (url.origin === self.location.origin) {
    event.respondWith(
      new Promise((resolve) => {
        let done = false;
        const fallback = () => caches.match(event.request).then((c) => c || (event.request.mode === "navigate" ? caches.match("./index.html") : undefined));
        const timer = setTimeout(() => { if (!done) fallback().then((c) => { if (c && !done) { done = true; resolve(c); } }); }, 4000);
        fetch(event.request, { cache: "no-cache" })
          .then((res) => {
            if (res && res.ok) {
              const clone = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
            }
            if (!done) { done = true; clearTimeout(timer); resolve(res); }
          })
          .catch(() => fallback().then((c) => { if (!done) { done = true; clearTimeout(timer); resolve(c || Response.error()); } }));
      })
    );
    return;
  }

  // Externa bibliotek (CDN) hanteras av webbläsaren som vanligt, precis som förut.

});

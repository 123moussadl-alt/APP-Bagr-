/**
 * Service worker Educ'CEB Bagré — lecture seule hors ligne.
 *
 * Sécurité production :
 * - Aucune requête non-GET n'est interceptée, mise en cache ou rejouée.
 * - Aucun event `sync` / background sync : le cache ne peut jamais réécrire
 *   une note déjà enregistrée par un autre enseignant.
 * - NetworkFirst + Cache API pour les GET uniquement (consultation en cache).
 */

const SHELL_CACHE = "educ-ceb-bagre-shell-v11";
const DATA_CACHE = "educ-ceb-bagre-data-v10";
const CURRENT_CACHES = [SHELL_CACHE, DATA_CACHE];
const APP_SHELL = [
  "/",
  "/index.html",
  "/manifest.webmanifest",
  "/manifest.json",
  "/logo.png",
  "/logo.png?v=4",
  "/logo.svg"
];
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // addAll échoue en bloc si une seule ressource manque : on tolère les
    // absences pour ne jamais bloquer l'installation du service worker.
    await Promise.allSettled(
      APP_SHELL.map(url => cache.add(new Request(url, { cache: "reload" })))
    );
    // Les fichiers Vite sont hachés : on les découvre dans index.html pour
    // garantir une consultation hors ligne dès la première installation.
    try {
      const response = await fetch(new Request("/index.html", { cache: "reload" }));
      if (response && response.ok) {
        const html = await response.clone().text();
        const assets = new Set();
        const assetPattern = /(?:src|href)=["'](\/assets\/[^"']+)["']/g;
        let match;
        while ((match = assetPattern.exec(html))) assets.add(match[1]);
        await Promise.allSettled(
          Array.from(assets).map(url => cache.add(new Request(url, { cache: "reload" })))
        );
        await cache.put("/index.html", response);
      }
    } catch (error) {
      // Une découverte d'assets ratée ne doit jamais empêcher l'installation.
    }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(key => key.startsWith("educ-ceb-bagre-") && !CURRENT_CACHES.includes(key))
        .map(key => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

self.addEventListener("message", event => {
  const data = event.data || {};
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (data.type === "CLEAR_DATA_CACHE") {
    // Appelé à la déconnexion : aucune donnée scolaire mise en cache ne doit
    // rester consultable par un autre utilisateur du même appareil.
    event.waitUntil(caches.delete(DATA_CACHE));
  }
});

function isExcludedFromCache(url) {
  // Jamais de cache pour les jetons/sessions, le realtime ou les fonctions.
  if (/\/auth\/v1\/(token|logout|user)(\/|$)/.test(url.pathname)) return true;
  if (/^\/(realtime|functions)(\/|$)/.test(url.pathname)) return true;
  return false;
}

function fetchWithTimeout(request) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("network-timeout")), NETWORK_TIMEOUT_MS);
    fetch(request).then(
      response => { clearTimeout(timer); resolve(response); },
      error => { clearTimeout(timer); reject(error); }
    );
  });
}

function offlineReadOnlyResponse() {
  return new Response(
    JSON.stringify({
      offline: true,
      readOnly: true,
      message: "Hors ligne — consultation en lecture seule. Aucun enregistrement n'est possible."
    }),
    { status: 503, headers: { "Content-Type": "application/json; charset=utf-8" } }
  );
}

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetchWithTimeout(request);
    if (response && response.ok) {
      // Le clone est mis en cache uniquement pour les GET réussis.
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreVary: true });
    if (cached) return cached;
    if (request.mode === "navigate") {
      const shell = await caches.match("/index.html") || await caches.match("/");
      if (shell) return shell;
    }
    return offlineReadOnlyResponse();
  }
}

self.addEventListener("fetch", event => {
  const request = event.request;

  // GARANTIE ABSOLUE : les écritures (POST/PUT/PATCH/DELETE) ne sont jamais
  // interceptées, mises en cache ni rejouées par le service worker.
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;
  if (isExcludedFromCache(url)) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, SHELL_CACHE));
    return;
  }

  const isSameOrigin = url.origin === self.location.origin;
  const isSupabaseRest = /\/rest\/v1\//.test(url.pathname);

  // GET de l'application + GET Supabase (notes, listes, profils) : lecture
  // hors ligne via cache, mais toujours réseau prioritaire quand disponible.
  if (isSameOrigin || isSupabaseRest) {
    event.respondWith(networkFirst(request, isSupabaseRest ? DATA_CACHE : SHELL_CACHE));
  }
});

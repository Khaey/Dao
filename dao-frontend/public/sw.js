// #926 — Carnet de chantier sur téléphone : garder l'écran du carnet sans réseau, et afficher les alertes.
// Aucune réponse d'API n'est gardée ici : seulement l'écran vide du carnet, les fichiers de l'application et les photos déjà vues.
const PAGES = 'dao-pages-v1', FILES = 'dao-fichiers-v1', PHOTOS = 'dao-photos-v1';
const CARNET = /^\/app\/carnet\/[0-9a-f-]{36}$/i;
const LIMITS = { [PAGES]: 12, [FILES]: 220, [PHOTOS]: 150 };
const OFFLINE = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>D.A.O.</title>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f2ece4;color:#101b1a;font-family:Outfit,system-ui,sans-serif">
<main style="max-width:340px;padding:24px;text-align:center"><p style="font-size:26px;font-weight:800;margin:0">D.A.O<span style="color:#f26b1d">.</span></p>
<h1 style="font-size:20px;margin:18px 0 6px">Pas de réseau</h1><p style="margin:0 0 18px;line-height:1.5">Vos envois gardés sur ce téléphone ne sont pas perdus. Rouvrez D.A.O. avec du réseau.</p>
<p lang="ar" dir="rtl" style="margin:0 0 18px;line-height:1.7">ما فمّاش شبكة. اللي حضّرتو باش تبعثو محفوظ في التليفون. عاود حلّ D.A.O. كي ترجع الشبكة.</p>
<a href="/app" style="display:inline-block;background:#f26b1d;color:#fff;font-weight:700;padding:12px 20px;border-radius:10px;text-decoration:none">Réessayer</a></main></body></html>`;

async function keep(name, key, response) {
  const cache = await caches.open(name);
  await cache.delete(key);
  await cache.put(key, response);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - LIMITS[name])).map(old => cache.delete(old)));
}
async function firstKept(event, name, key) {
  const known = await (await caches.open(name)).match(key);
  if (known) return known;
  const response = await fetch(event.request);
  if (response.ok && response.type !== 'opaque') event.waitUntil(keep(name, key, response.clone()).catch(() => undefined));
  return response;
}
async function page(event, url) {
  try {
    const response = await fetch(event.request);
    if (response.ok && !response.redirected && CARNET.test(url.pathname)) event.waitUntil(keep(PAGES, url.pathname, response.clone()).catch(() => undefined));
    return response;
  } catch {
    const cache = await caches.open(PAGES);
    const known = CARNET.test(url.pathname) && await cache.match(url.pathname);
    if (known) return known;
    // Sans réseau, le dernier carnet ouvert reste utilisable pour prendre des photos.
    const last = (await cache.keys()).at(-1);
    if (last && url.pathname === '/app') return Response.redirect(last.url, 302);
    return new Response(OFFLINE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === self.location.origin) {
    if (request.mode === 'navigate') { if (url.pathname.startsWith('/app')) event.respondWith(page(event, url)); }
    else if (url.pathname.startsWith('/_next/static/')) event.respondWith(firstKept(event, FILES, url.pathname));
    else if (/^\/(simulateur|icone)\/[\w-]+\.(webp|png)$/.test(url.pathname)) event.respondWith(firstKept(event, FILES, url.pathname));
  } else if (request.mode === 'cors' && /\/storage\/v1\/object\/sign\/dao-private\/project\/[^?]+-carnet\.(jpg|png|webp)$/.test(url.pathname)) {
    // Le lien change à chaque visite, la photo jamais : elle n'est téléchargée qu'une fois.
    event.respondWith(firstKept(event, PHOTOS, url.origin + url.pathname));
  }
});

self.addEventListener('push', event => {
  let alert = {};
  try { alert = event.data.json(); } catch { /* message illisible : alerte générale */ }
  event.waitUntil(self.registration.showNotification(alert.title || 'D.A.O.', {
    body: alert.body || '', icon: '/icone/dao-192.png', badge: '/icone/dao-badge.png', tag: alert.tag, renotify: Boolean(alert.tag), lang: alert.lang, dir: alert.dir,
    data: { url: typeof alert.url === 'string' && alert.url.startsWith('/app/') ? alert.url : '/app/notifications' },
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const url = event.notification.data?.url || '/app/notifications';
    // Une fenêtre en arrière-plan est endormie : l'attendre laisserait l'alerte sans effet. Le téléphone ouvre alors l'icône lui-même.
    const seen = (await self.clients.matchAll({ type: 'window' })).find(client => client.visibilityState === 'visible');
    if (!seen) return self.clients.openWindow(url);
    try { await seen.focus(); } catch { return self.clients.openWindow(url); }
    return seen.navigate(url);
  })());
});

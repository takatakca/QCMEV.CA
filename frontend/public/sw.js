/**
 * Une seule chose : quand une page ne peut pas s'ouvrir (pas de connexion, ou le service qui redémarre), montrer
 * /hors-ligne.html, qui revient d'elle-même. Rien d'autre n'est gardé : ni page, ni vente, ni réponse de l'API. Ce qui est à
 * l'écran vient toujours du serveur, et une mise à jour du site ne laisse jamais une vieille version.
 *
 * Le nom du cache porte l'empreinte de la page : scripts/offline-page.test.mjs la compare, et dit laquelle écrire.
 */
const PAGE = '/hors-ligne.html';
const CACHE = 'hors-ligne-db1440f2';
/** What a relay answers for a service that is not there. An error of the site itself (500) keeps its own page. */
const AWAY = [502, 503, 504];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(new Request(PAGE, { cache: 'reload' }))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith((async () => {
    const answer = await fetch(event.request).catch(() => null);
    if (answer && !AWAY.includes(answer.status)) return answer;
    return (await caches.match(PAGE)) ?? answer ?? Response.error();
  })());
});

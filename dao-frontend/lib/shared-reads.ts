import { timedFetch } from './timed-fetch';

// Le menu, la barre du haut et l'écran demandent souvent la même lecture au même instant (rôles, profil, synthèse
// du chantier). La base partagée ralentit quand le nombre de lectures monte (#915) : une lecture identique déjà en
// route est donc partagée, puis oubliée dès sa réponse. Rien n'est gardé en mémoire ensuite.
const READ_RPC = /\/rest\/v1\/rpc\/(project_today_v1|schedule_delays_v1)$/;
/** Au-delà, une action a pu passer par `/api` entre-temps : on relit. */
const SHARE_MS = 1_000;
const inFlight = new Map<string, { at: number; response: Promise<Response> }>();

const headerKey = (headers: Headers) => ['authorization', 'accept', 'accept-profile', 'content-profile', 'prefer', 'range']
  .map(name => headers.get(name) ?? '').join('\n');

export async function sharedReadFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  if (typeof input !== 'string' && !(input instanceof URL)) return timedFetch(input, init);
  const url = String(input);
  const method = (init.method ?? 'GET').toUpperCase();
  const path = url.split('?')[0];
  if (!path.includes('/rest/v1/')) return timedFetch(input, init);
  const read = method === 'GET' || (method === 'POST' && READ_RPC.test(path) && typeof init.body === 'string');
  if (!read) {
    // Une écriture rend douteuse toute lecture partie avant elle, au départ comme à l'arrivée.
    inFlight.clear();
    try { return await timedFetch(input, init); } finally { inFlight.clear(); }
  }
  // Une lecture annulable par son écran n'est pas partagée : l'annuler couperait les autres.
  if (init.signal) return timedFetch(input, init);
  const key = [method, url, headerKey(new Headers(init.headers)), init.body ?? ''].join('\n');
  const known = inFlight.get(key);
  if (known && Date.now() - known.at < SHARE_MS) return (await known.response).clone();
  const entry = { at: Date.now(), response: timedFetch(input, init) };
  inFlight.set(key, entry);
  const forget = () => { if (inFlight.get(key) === entry) inFlight.delete(key); };
  entry.response.then(forget, forget);
  return (await entry.response).clone();
}

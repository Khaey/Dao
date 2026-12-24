// Une base saturée ne refuse pas les requêtes, elle les laisse en attente : sans délai maximal, un écran reste
// en squelette et la connexion reste sur « Connexion… ». Le délai transforme cette attente en erreur, que chaque
// écran affiche déjà avec « Réessayer ».
export const READ_TIMEOUT_MS = 15_000;
/** Plus long que la limite d'une instruction en base (8 s), pour ne pas abandonner une écriture qui va aboutir. */
export const WRITE_TIMEOUT_MS = 30_000;

export class ServerTimeoutError extends Error {
  /** Lu par le client Supabase : sans ce code, il relancerait trois fois une lecture déjà trop lente (une minute
   * d'attente de plus, et quatre fois la charge sur une base saturée). */
  readonly code = 'ABORT_ERR';
  constructor(write: boolean) {
    super(write ? 'Le serveur ne répond pas. Vérifiez si l’action a été enregistrée avant de réessayer.'
      : 'Le serveur met trop de temps à répondre. Réessayez.');
    this.name = 'ServerTimeoutError';
  }
}

const NO_TIMEOUT = /\/storage\/v1\/|\/api\/documents\//; // Fichiers : la durée dépend de leur taille et du réseau.
const READ_ONLY_POST = /\/auth\/v1\/token/;

export async function timedFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const request = typeof Request !== 'undefined' && input instanceof Request ? input : null;
  const url = request ? request.url : String(input);
  if (NO_TIMEOUT.test(url)) return fetch(input, init);
  const method = (init.method ?? request?.method ?? 'GET').toUpperCase();
  const write = method !== 'GET' && method !== 'HEAD' && !READ_ONLY_POST.test(url);
  const outer = init.signal ?? request?.signal;
  const controller = new AbortController();
  const forward = () => controller.abort(outer?.reason);
  if (outer?.aborted) forward(); else outer?.addEventListener('abort', forward, { once: true });
  let expired = false;
  const timer = setTimeout(() => { expired = true; controller.abort(); }, write ? WRITE_TIMEOUT_MS : READ_TIMEOUT_MS);
  try {
    // L'annulation par l'écran reste branchée après les en-têtes, pour interrompre aussi la lecture du corps.
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    outer?.removeEventListener('abort', forward);
    if (expired) throw new ServerTimeoutError(write);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

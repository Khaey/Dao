import { DomainError } from '../lib/errors.js';
import { SimulatorInputError } from '../simulator/engine.js';

const noStore = { 'Cache-Control': 'private, no-store' };
const json = (data: unknown, status = 200, headers: Record<string, string> = noStore) => Response.json(data, { status, headers });
const fail = (status: number, code: string, error: string) => json({ error, code }, status);

function failure(error: any) {
  if (error instanceof SimulatorInputError) return fail(400, 'BAD_REQUEST', error.message);
  if (error instanceof DomainError) {
    const status = { BAD_REQUEST: 400, RATE_LIMITED: 429, EMAIL_DELIVERY: 502, EMAIL_CONFIGURATION: 503, UNAVAILABLE: 503, NOT_FOUND: 404, CONFLICT: 409 }[error.code] ?? 400;
    return fail(status, error.code, error.message);
  }
  if (error?.code === '42501') return fail(403, 'FORBIDDEN', 'Action non autorisée.');
  if (error?.code === 'P0002') return fail(404, 'NOT_FOUND', 'Simulation introuvable pour ce compte : utilisez l’adresse e-mail qui a reçu le rapport.');
  if (error?.code === '40001') return fail(409, 'CONFLICT', 'La valeur a changé entre-temps. Rechargez la page.');
  if (['22023', '23514', '23505', '22P02', '22007', '22008'].includes(error?.code)) return fail(400, 'BAD_REQUEST', 'Demande invalide.');
  return fail(503, 'UNAVAILABLE', 'Le simulateur est momentanément indisponible.');
}

async function body(request: Request, limit: number) {
  const raw = await request.text();
  if (raw.length > limit) throw new SimulatorInputError('Demande trop volumineuse.');
  try { const parsed = JSON.parse(raw); if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(); return parsed as Record<string, unknown>; }
  catch { throw new SimulatorInputError('Corps JSON invalide.'); }
}

/**
 * Lecture partagée de la façade publique du simulateur (#861) : tous les visiteurs reçoivent le même référentiel,
 * une seule lecture en base suffit donc par période, même en cas d'affluence.
 * Un échec n'est jamais gardé et une valeur expirée n'est jamais resservie : un prix retiré disparaît
 * dès l'expiration. La demande de rapport PDF ne passe pas par ici et relit toujours la base.
 */
export const SIMULATOR_CATALOG_TTL_MS = 10_000;

export function sharedCatalog<T>(read: () => Promise<T>, ttlMs = SIMULATOR_CATALOG_TTL_MS, now: () => number = Date.now) {
  let current: { value: Promise<T>; expiresAt: number } | null = null;
  return (): Promise<T> => {
    if (current && now() < current.expiresAt) return current.value;
    const entry = { value: read(), expiresAt: now() + ttlMs };
    current = entry;
    entry.value.catch(() => { if (current === entry) current = null; });
    return entry.value;
  };
}

/** API publique, sans compte : GET façade (référentiel publié + barème vérifié), POST demande de rapport PDF. */
export function createSimulatorPublicHandler(service: {
  catalog(): Promise<unknown>;
  requestReport(input: { answers: unknown; contact: unknown; consent: unknown; clientHash: string | null }): Promise<{ reference: string; email: string }>;
}, clientHash: (request: Request) => string | null) {
  return async (request: Request) => {
    try {
      if (request.method === 'GET') return json({ data: await service.catalog() });
      if (request.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.');
      const input = await body(request, 16_000);
      if (Object.keys(input).some(key => !['action', 'answers', 'contact', 'consent'].includes(key)) || input.action !== 'report') {
        return fail(400, 'BAD_REQUEST', 'Action inconnue ou champ inattendu.');
      }
      return json({ data: await service.requestReport({ answers: input.answers, contact: input.contact, consent: input.consent, clientHash: clientHash(request) }) });
    } catch (error) { return failure(error); }
  };
}

/** Reprise après inscription (JWT obligatoire) : crée le brouillon de l'assistant BTP. */
export function createSimulatorClaimHandler(claim: (actorId: string, input: { answers?: unknown; reference?: string }) => Promise<{ draftId: string; revision: number }>,
  resolveActor: (authorization: string | null) => Promise<{ id: string } | null>) {
  return async (request: Request) => {
    try {
      if (request.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.');
      const actor = await resolveActor(request.headers.get('authorization'));
      if (!actor) return fail(401, 'UNAUTHENTICATED', 'Authentification requise.');
      const input = await body(request, 16_000);
      const keys = Object.keys(input);
      if (keys.length !== 1 || !['answers', 'reference'].includes(keys[0])) return fail(400, 'BAD_REQUEST', 'Indiquez la simulation à reprendre.');
      return json({ data: await claim(actor.id, input as { answers?: unknown; reference?: string }) });
    } catch (error) { return failure(error); }
  };
}

/** Liste unique des prix estimés (référentiel) : même garde, RPC dédiée. */
const PRICE_ACTIONS = ['price_list', 'price_set'];
/** Prix du marché (#1012) : ce que les devis disent d'un prix, puis la décision d'un Admin. */
const MARKET_ACTIONS = ['market_list', 'market_accept', 'market_keep', 'market_settings'];
const ADMIN_ACTIONS = [...PRICE_ACTIONS, ...MARKET_ACTIONS, 'list', 'register_source', 'record', 'verify', 'reject', 'retire'];
/** Administration du barème : Admin D.A.O. uniquement, revérifié par la RPC. */
export function createSimulatorAdminHandler(db: { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: any; error: any }> },
  resolveActor: (authorization: string | null) => Promise<{ id: string } | null>) {
  return async (request: Request) => {
    try {
      const actor = await resolveActor(request.headers.get('authorization'));
      if (!actor) return fail(401, 'UNAUTHENTICATED', 'Authentification requise.');
      let action = 'list', input: Record<string, unknown> = {};
      if (request.method === 'POST') {
        const parsed = await body(request, 8_000);
        if (Object.keys(parsed).some(key => !['action', 'input'].includes(key)) || typeof parsed.action !== 'string' || !ADMIN_ACTIONS.includes(parsed.action)
          || (parsed.input != null && (typeof parsed.input !== 'object' || Array.isArray(parsed.input)))) return fail(400, 'BAD_REQUEST', 'Action inconnue.');
        action = parsed.action; input = (parsed.input as Record<string, unknown>) ?? {};
      } else if (request.method !== 'GET') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.');
      const { data, error } = await db.rpc(PRICE_ACTIONS.includes(action) ? 'btp_dao_price_admin_v1' : MARKET_ACTIONS.includes(action) ? 'market_price_admin_v1' : 'btp_sim_admin_v1', { p_action: action, p_input: input });
      if (error) throw error;
      return json({ data });
    } catch (error) { return failure(error); }
  };
}

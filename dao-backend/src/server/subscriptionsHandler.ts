// Abonnements : l'abonné choisit une formule et signale son virement ; l'Admin confirme, prolonge et règle les formules.
// Aucun prélèvement ni appel bancaire. Droits, prix et états sont appliqués en base.
type RpcDb = { rpc(name: string, args?: Record<string, unknown>): PromiseLike<{ data: any; error: any }> };
export type SubscriptionScope = 'mine' | 'admin';

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9._:-]{8,100}$/;
type Check = (value: unknown) => boolean;
const text = (min: number, max: number): Check => v => typeof v === 'string' && v.trim().length >= min && v.trim().length <= max;
const integer = (min: number, max: number): Check => v => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const empty = (check: Check): Check => v => v === null || check(v);
const bool: Check = v => typeof v === 'boolean', uuid: Check = v => typeof v === 'string' && UUID.test(v);
const profile: Check = v => ['contractor', 'client', 'engineering', 'supplier'].includes(v as string);
const millimes: Check = v => typeof v === 'string' && /^\d{1,9}$/.test(v);
const paid: Check = v => v === 'pro' || v === 'company';

const COMMANDS: Record<SubscriptionScope, Record<string, Record<string, Check>>> = {
  mine: {
    start_trial: { profile, plan: paid }, cancel_payment: { profile },
    declare_payment: { profile, plan: paid, months: v => v === 1 || v === 3 || v === 12, amountMillimes: millimes },
  },
  admin: {
    set_rules: { enabled: bool, trialDays: integer(0, 90), reminderDays: integer(0, 60), graceDays: integer(0, 90), accountHolder: empty(text(2, 120)), rib: empty(text(20, 40)) },
    set_profile: { profile, charged: bool },
    set_plan: { profile, plan: v => v === 'free' || paid(v), priceMillimes: millimes, limit: empty(integer(0, 1000)) },
    confirm: { paymentId: uuid }, reject: { paymentId: uuid, reason: text(5, 500) },
    extend: { userId: uuid, profile, days: integer(1, 365) }, end: { userId: uuid, profile, reason: text(5, 500) },
  },
};

export function subscriptionError(error: any): { status: number; code: string; message: string } {
  const hint = String(error?.hint ?? '');
  if (hint === 'subscription_closed') return { status: 409, code: 'CLOSED', message: 'Les abonnements ne sont pas ouverts pour ce profil : D.A.O. reste gratuit.' };
  if (hint === 'subscription_trial_used') return { status: 409, code: 'TRIAL_USED', message: 'L’essai a déjà été utilisé.' };
  if (hint === 'subscription_changed') return { status: 409, code: 'CHANGED', message: 'Cet abonnement vient de changer. Voici sa dernière version.' };
  if (error?.code === '42501') return { status: 403, code: 'FORBIDDEN', message: 'Vous n’avez pas accès à cet abonnement.' };
  if (['22023', '22P02', '23514'].includes(error?.code)) return { status: 400, code: 'BAD_REQUEST', message: 'Enregistrement refusé : vérifiez les valeurs, le titulaire et le RIB.' };
  return { status: 503, code: 'UNAVAILABLE', message: 'Les abonnements sont momentanément indisponibles. Réessayez dans un instant.' };
}

/** Valide la forme d'une commande : tous les champs attendus, aucun autre. */
export function normalizeSubscriptionCommand(scope: SubscriptionScope, body: unknown): { action: string; key: string; input: Record<string, unknown> } | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const { action, idempotencyKey, ...input } = body as Record<string, unknown>;
  if (typeof action !== 'string' || !Object.hasOwn(COMMANDS[scope], action) || typeof idempotencyKey !== 'string' || !KEY.test(idempotencyKey)) return null;
  const fields = COMMANDS[scope][action];
  if (Object.keys(input).some(name => !Object.hasOwn(fields, name)) || Object.keys(fields).some(name => !fields[name](input[name]))) return null;
  return { action, key: idempotencyKey, input };
}

export function createSubscriptionsHandler(db: RpcDb, resolveActor: (authorization: string | null) => Promise<{ id: string } | null>, scope: SubscriptionScope) {
  const fail = (status: number, code: string, error: string) => Response.json({ error, code }, { status, headers });
  const names = scope === 'admin' ? ['subscription_admin_v1', 'subscription_admin_command_v1'] : ['subscription_mine_v1', 'subscription_command_v1'];
  return async (request: Request) => {
    try {
      if (!await resolveActor(request.headers.get('authorization'))) return fail(401, 'UNAUTHENTICATED', 'Authentification requise.');
      let result;
      if (request.method === 'GET') result = await db.rpc(names[0]);
      else if (request.method === 'POST') {
        const raw = await request.text();
        if (raw.length > 4_000) return fail(413, 'PAYLOAD_TOO_LARGE', 'Demande trop volumineuse.');
        let body: unknown; try { body = JSON.parse(raw); } catch { body = null; }
        const command = normalizeSubscriptionCommand(scope, body);
        if (!command) return fail(400, 'BAD_REQUEST', 'Demande invalide : vérifiez les valeurs saisies.');
        result = await db.rpc(names[1], { p_action: command.action, p_input: command.input, p_idempotency_key: command.key });
      } else return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.');
      if (result.error) { const e = subscriptionError(result.error); return fail(e.status, e.code, e.message); }
      return Response.json({ data: result.data }, { headers });
    } catch { return fail(503, 'UNAVAILABLE', subscriptionError(null).message); }
  };
}

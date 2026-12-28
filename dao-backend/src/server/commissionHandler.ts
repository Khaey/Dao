// Commission D.A.O. d'un chantier : l'Admin la fixe, le Client l'accepte puis signale son virement, l'Admin le confirme.
// Aucun prélèvement ni appel bancaire. Droits, montants et états sont appliqués en base.
type RpcDb = { rpc(name: string, args?: Record<string, unknown>): PromiseLike<{ data: any; error: any }> };

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9._:-]{8,100}$/;
type Check = (value: unknown) => boolean;
const uuid: Check = v => typeof v === 'string' && UUID.test(v);
const millimes = (digits: number): Check => v => typeof v === 'string' && new RegExp(`^[1-9]\\d{0,${digits - 1}}$`).test(v);
const reason: Check = v => typeof v === 'string' && v.trim().length >= 5 && v.trim().length <= 500;
const is = (value: string): Check => v => v === value;

/** Une forme exacte par commande ; `set` en a une par façon de payer. */
const COMMANDS: Record<string, Array<Record<string, Check>>> = {
  set: [{ projectId: uuid, mode: is('percent'), rateBps: v => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 10_000 },
    { projectId: uuid, mode: is('fixed'), fixedMillimes: millimes(11) }, { projectId: uuid, mode: is('none') }],
  accept: [{ projectId: uuid, termsId: uuid }],
  declare: [{ projectId: uuid, amountMillimes: millimes(15) }],
  confirm: [{ transferId: uuid }], reject: [{ transferId: uuid, reason }],
};

export function commissionError(error: any): { status: number; code: string; message: string } {
  const hint = String(error?.hint ?? '');
  if (hint === 'commission_changed') return { status: 409, code: 'CHANGED', message: 'Cette commission vient de changer. Voici sa dernière version.' };
  if (hint === 'commission_paid') return { status: 409, code: 'PAID', message: 'Cette commission est déjà payée : elle ne change plus.' };
  if (hint === 'commission_account') return { status: 409, code: 'NO_ACCOUNT', message: 'Enregistrez d’abord le RIB de D.A.O. dans Abonnements, Formules et réglages.' };
  if (error?.code === '42501') return { status: 403, code: 'FORBIDDEN', message: 'Vous n’avez pas accès à cette commission.' };
  if (['22023', '22P02', '23514'].includes(error?.code)) return { status: 400, code: 'BAD_REQUEST', message: 'Enregistrement refusé : vérifiez les valeurs saisies.' };
  return { status: 503, code: 'UNAVAILABLE', message: 'La commission est momentanément indisponible. Réessayez dans un instant.' };
}

export function normalizeCommissionCommand(body: unknown): { action: string; key: string; input: Record<string, unknown> } | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const { action, idempotencyKey, ...input } = body as Record<string, unknown>;
  if (typeof action !== 'string' || !Object.hasOwn(COMMANDS, action) || typeof idempotencyKey !== 'string' || !KEY.test(idempotencyKey)) return null;
  const fits = (fields: Record<string, Check>) => Object.keys(input).every(name => Object.hasOwn(fields, name)) && Object.keys(fields).every(name => fields[name](input[name]));
  return COMMANDS[action].some(fits) ? { action, key: idempotencyKey, input } : null;
}

/** GET avec `project_id` : la commission d'un chantier. Sans : les virements à vérifier, Admin seul. */
export function createCommissionHandler(db: RpcDb, resolveActor: (authorization: string | null) => Promise<{ id: string } | null>) {
  const fail = (status: number, code: string, error: string) => Response.json({ error, code }, { status, headers });
  return async (request: Request) => {
    try {
      if (!await resolveActor(request.headers.get('authorization'))) return fail(401, 'UNAUTHENTICATED', 'Authentification requise.');
      let result;
      if (request.method === 'GET') {
        const project = new URL(request.url).searchParams.get('project_id');
        if (project !== null && !uuid(project)) return fail(400, 'BAD_REQUEST', 'Chantier invalide.');
        result = await (project === null ? db.rpc('commission_admin_v1') : db.rpc('commission_v1', { p_project_id: project }));
      } else if (request.method === 'POST') {
        const raw = await request.text();
        if (raw.length > 4_000) return fail(413, 'PAYLOAD_TOO_LARGE', 'Demande trop volumineuse.');
        let body: unknown; try { body = JSON.parse(raw); } catch { body = null; }
        const command = normalizeCommissionCommand(body);
        if (!command) return fail(400, 'BAD_REQUEST', 'Demande invalide : vérifiez les valeurs saisies.');
        result = await db.rpc('commission_command_v1', { p_action: command.action, p_input: command.input, p_idempotency_key: command.key });
      } else return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.');
      if (result.error) { const e = commissionError(result.error); return fail(e.status, e.code, e.message); }
      return Response.json({ data: result.data }, { headers });
    } catch { return fail(503, 'UNAVAILABLE', commissionError(null).message); }
  };
}

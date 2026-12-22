// #850 — API JWT du suivi déclaratif des versements d'un lot attribué (déclaration, confirmation, désaccord, correction).
// Toute règle (parties au lot, bénéficiaire seul à confirmer, historique append-only, rejeu) est appliquée en base ;
// ce handler valide la forme et traduit les erreurs. Aucun mouvement d'argent, dette, facture ni montant exigible.
type RpcDb = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: any }> };

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9._:-]{8,100}$/;
const MILLIMES = /^[1-9][0-9]{0,14}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = ['advance', 'settlement'];
const METHODS = ['cash', 'transfer', 'cheque', 'other'];
const UNAVAILABLE = 'Suivi des versements temporairement indisponible.';

const DETAILS = ['kind', 'amountMillimes', 'paidOn', 'method', 'note', 'installmentNo', 'documentIds'];
const FIELDS = {
  declare: ['awardItemId', ...DETAILS, 'historyComplete'], correct: ['paymentId', ...DETAILS, 'reason'],
  attach: ['paymentId', 'documentIds'], confirm: ['paymentId', 'historyComplete'], dispute: ['paymentId', 'reason'],
  withdraw: ['paymentId', 'reason'], cancel_request: ['paymentId', 'reason'], cancel_accept: ['paymentId'], cancel_refuse: ['paymentId', 'reason'],
  history_state: ['awardItemId'], history_confirm: ['awardItemId'], history_reject: ['awardItemId', 'reason'],
} as const;
export type LotPaymentAction = keyof typeof FIELDS;
const REASON_REQUIRED: LotPaymentAction[] = ['correct', 'dispute', 'cancel_request', 'cancel_refuse', 'history_reject'];

export function lotPaymentErrorMessage(error: any): { status: number; code: string; message: string } {
  const hint = String(error?.hint ?? '');
  if (hint === 'payment_client_only') return { status: 403, code: 'CLIENT_ONLY', message: 'Seul le Client déclare, corrige ou retire un versement.' };
  if (hint === 'payment_other_party') return { status: 403, code: 'OTHER_PARTY', message: 'Cette réponse revient à l’autre partie au lot.' };
  if (hint === 'payment_closed') return { status: 409, code: 'CLOSED', message: 'Ce versement a déjà été traité. La liste a été rechargée.' };
  if (hint === 'payment_history_closed') return { status: 409, code: 'CLOSED', message: 'L’historique de ce lot a déjà été traité. La liste a été rechargée.' };
  if (hint === 'payment_award_inactive') return { status: 409, code: 'INACTIVE', message: 'L’attribution de ce lot n’est plus active : aucun nouveau versement ne peut y être déclaré.' };
  if (hint === 'payment_archived') return { status: 409, code: 'ARCHIVED', message: 'Ce chantier est archivé : son suivi des versements est en lecture seule.' };
  if (hint === 'payment_future_date') return { status: 400, code: 'BAD_REQUEST', message: 'La date du versement ne peut pas être dans le futur.' };
  if (hint === 'payment_installment') return { status: 400, code: 'BAD_REQUEST', message: 'Cette échéance ne figure pas dans les conditions convenues.' };
  if (error?.code === '42501') return { status: 403, code: 'FORBIDDEN', message: 'Les versements sont réservés au Client, à l’Artisan titulaire du lot et au gestionnaire du chantier.' };
  if (error?.code === 'P0002') return { status: 404, code: 'NOT_FOUND', message: 'Lot attribué ou versement introuvable.' };
  if (error?.code === '23505') return { status: 409, code: 'CLOSED', message: 'Ce versement a déjà été traité. La liste a été rechargée.' };
  if (['22023', '22P02', '23503', '23514'].includes(error?.code)) return { status: 400, code: 'BAD_REQUEST', message: 'Demande refusée : montant, date, motif ou justificatif invalide.' };
  return { status: 503, code: 'UNAVAILABLE', message: UNAVAILABLE };
}

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const id = (value: unknown) => typeof value === 'string' && UUID.test(value) ? value.toLowerCase() : null;

/** Forme stricte : montant positif en millimes entiers, date réelle, motif de 5 à 2000 caractères, champs connus seulement. */
export function normalizeLotPaymentCommand(body: unknown): { action: LotPaymentAction; input: Record<string, unknown>; key: string } | null {
  if (!isObject(body)) return null;
  const { action: rawAction, idempotencyKey, ...input } = body;
  if (typeof rawAction !== 'string' || !Object.hasOwn(FIELDS, rawAction) || typeof idempotencyKey !== 'string' || !KEY.test(idempotencyKey)) return null;
  const action = rawAction as LotPaymentAction;
  const fields: readonly string[] = FIELDS[action];
  if (Object.keys(input).some(key => !fields.includes(key))) return null;
  const target = id(input[fields[0]]);
  if (!target) return null;
  const out: Record<string, unknown> = { [fields[0]]: target };

  if (action === 'declare' || action === 'correct') {
    const amount = typeof input.amountMillimes === 'number' && Number.isSafeInteger(input.amountMillimes) ? String(input.amountMillimes) : input.amountMillimes;
    if (typeof amount !== 'string' || !MILLIMES.test(amount) || BigInt(amount) > BigInt('100000000000000')) return null;
    if (!KINDS.includes(input.kind as string) || !METHODS.includes(input.method as string)) return null;
    if (typeof input.paidOn !== 'string' || !DATE.test(input.paidOn) || Number.isNaN(Date.parse(input.paidOn + 'T00:00:00Z'))
      || new Date(input.paidOn + 'T00:00:00Z').toISOString().slice(0, 10) !== input.paidOn) return null;
    Object.assign(out, { kind: input.kind, amountMillimes: amount, paidOn: input.paidOn, method: input.method });
    if (input.note != null && input.note !== '') {
      if (typeof input.note !== 'string' || input.note.trim().length > 500) return null;
      if (input.note.trim()) out.note = input.note.trim();
    }
    if (input.installmentNo != null) {
      if (!Number.isInteger(input.installmentNo) || (input.installmentNo as number) < 1 || (input.installmentNo as number) > 100) return null;
      out.installmentNo = input.installmentNo;
    }
  }
  if (input.documentIds != null || action === 'attach') {
    if (!Array.isArray(input.documentIds) || input.documentIds.length > 5 || (action === 'attach' && input.documentIds.length === 0)) return null;
    const ids = input.documentIds.map(id);
    if (ids.some(value => value === null)) return null;
    if (ids.length) out.documentIds = [...new Set(ids)];
  }
  if (input.historyComplete != null) {
    if (typeof input.historyComplete !== 'boolean') return null;
    if (input.historyComplete) out.historyComplete = true;
  }
  if (input.reason != null && input.reason !== '') {
    if (typeof input.reason !== 'string' || input.reason.trim().length < 5 || input.reason.trim().length > 2000) return null;
    out.reason = input.reason.trim();
  } else if (REASON_REQUIRED.includes(action)) return null;
  return { action, key: idempotencyKey, input: out };
}

export function createLotPaymentsHandler(db: RpcDb, resolveActor: (authorization: string | null) => Promise<{ id: string } | null>) {
  const fail = (status: number, code: string, error: string, extra: Record<string, string> = {}) =>
    Response.json({ error, code }, { status, headers: { ...headers, ...extra } });
  const rpcError = (error: any) => { const mapped = lotPaymentErrorMessage(error); return fail(mapped.status, mapped.code, mapped.message); };

  return async (request: Request) => {
    try {
      if (!await resolveActor(request.headers.get('authorization'))) return fail(401, 'UNAUTHENTICATED', 'Authentification requise.');
      if (request.method === 'GET') {
        const url = new URL(request.url);
        const keys = [...url.searchParams.keys()];
        const projectId = url.searchParams.get('project_id') ?? '';
        if (keys.length !== 1 || keys[0] !== 'project_id' || !UUID.test(projectId)) return fail(400, 'BAD_REQUEST', 'Paramètres invalides.');
        const { data, error } = await db.rpc('lot_payments_snapshot_v1', { p_project_id: projectId.toLowerCase() });
        if (error) return rpcError(error);
        if (!data) return fail(503, 'UNAVAILABLE', UNAVAILABLE);
        return Response.json({ data }, { headers });
      }
      if (request.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.', { Allow: 'GET, POST' });
      const raw = await request.text();
      if (raw.length > 16_000) return fail(413, 'PAYLOAD_TOO_LARGE', 'Commande trop volumineuse.');
      let body: unknown;
      try { body = JSON.parse(raw); } catch { return fail(400, 'BAD_REQUEST', 'Corps JSON invalide.'); }
      const command = normalizeLotPaymentCommand(body);
      if (!command) return fail(400, 'BAD_REQUEST', 'Versement invalide : vérifiez le montant, la date et le motif.');
      const { data, error } = await db.rpc('lot_payment_command_v1', { p_action: command.action, p_input: command.input, p_idempotency_key: command.key });
      if (error) return rpcError(error);
      if (!data) return fail(503, 'UNAVAILABLE', UNAVAILABLE);
      return Response.json({ data }, { headers });
    } catch {
      return fail(503, 'UNAVAILABLE', UNAVAILABLE);
    }
  };
}

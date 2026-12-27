// #850 — API JWT du suivi déclaratif des versements d'un lot attribué (déclaration, confirmation, désaccord, correction).
// Toute règle (parties au lot, bénéficiaire seul à confirmer, historique append-only, rejeu) est appliquée en base ;
// ce handler valide la forme et traduit les erreurs. Aucun mouvement d'argent, dette, facture ni montant exigible.
type RpcDb = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: any }> };

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9._:-]{8,100}$/;
const MILLIMES = /^[1-9][0-9]{0,14}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const RIB = /^\d{20}$/;
const KINDS = ['advance', 'settlement'];
const METHODS = ['cash', 'transfer', 'cheque', 'card', 'other'];
/** Lien de paiement de l'Artisan : seulement les domaines des deux prestataires tunisiens connus, comme en base. */
const PAYMENT_LINK = /^https:\/\/([a-z0-9-]+\.)*(konnect\.network|flouci\.com)\/[A-Za-z0-9/?&=_.%~+#-]*$/;
const UNAVAILABLE = 'Suivi des versements temporairement indisponible.';

const DETAILS = ['kind', 'amountMillimes', 'paidOn', 'method', 'note', 'installmentNo', 'documentIds'];
const FIELDS = {
  declare: ['awardItemId', ...DETAILS, 'historyComplete', 'requestId'], correct: ['paymentId', ...DETAILS, 'reason'],
  attach: ['paymentId', 'documentIds'], confirm: ['paymentId', 'historyComplete'], dispute: ['paymentId', 'reason'],
  withdraw: ['paymentId', 'reason'], cancel_request: ['paymentId', 'reason'], cancel_accept: ['paymentId'], cancel_refuse: ['paymentId', 'reason'],
  // #880 : demande de paiement par l'Artisan titulaire, réglée par virement hors de D.A.O.
  request: ['awardItemId', 'kind', 'label', 'amountMillimes', 'accountHolder', 'rib', 'installmentNo', 'paymentLink'],
  request_withdraw: ['requestId', 'reason'], request_refuse: ['requestId', 'reason'],
  // Avis technique de D.A.O. sur une étape, quand les deux parties ont choisi ce suivi.
  check_verify: ['requestId', 'note'], check_fix: ['requestId', 'note'], check_resubmit: ['requestId', 'note'],
  // Argent confié à un intermédiaire : chaque mouvement est confirmé à la main par la personne qui l'a constaté.
  held_declare: ['awardId', 'installmentNo', 'amountMillimes', 'reference'], held_withdraw: ['depositId'], held_ready: ['depositId', 'accountHolder', 'rib'],
  held_return_request: ['depositId', 'note'], held_return_accept: ['depositId'], held_return_refuse: ['depositId', 'note'],
  held_receive: ['depositId', 'reference', 'date'], held_missing: ['depositId', 'note'], held_verify: ['depositId', 'note'], held_fix: ['depositId', 'note'],
  held_release: ['depositId', 'reference', 'date'], held_return: ['depositId', 'reference', 'date'],
  history_state: ['awardItemId'], history_confirm: ['awardItemId'], history_reject: ['awardItemId', 'reason'],
} as const;
export type LotPaymentAction = keyof typeof FIELDS;
const REASON_REQUIRED: LotPaymentAction[] = ['correct', 'dispute', 'cancel_request', 'cancel_refuse', 'history_reject', 'request_refuse'];
const NOTE_REQUIRED: LotPaymentAction[] = ['check_fix', 'held_return_request', 'held_return_refuse', 'held_missing', 'held_fix'];
const isRequest = (action: LotPaymentAction) => action === 'request' || action === 'request_withdraw' || action === 'request_refuse';

const rpcName = (action: LotPaymentAction) => action.startsWith('held_') ? 'lot_held_command_v1' : action.startsWith('check_') ? 'lot_payment_check_command_v1' : isRequest(action) ? 'lot_payment_request_command_v1' : 'lot_payment_command_v1';

/** RIB tunisien : 20 chiffres, clé de contrôle modulo 97. */
export const validTunisianRib = (rib: string) => RIB.test(rib) && BigInt(rib) > BigInt(0) && BigInt(rib) % BigInt(97) === BigInt(0);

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
  if (hint === 'payment_request_contractor_only') return { status: 403, code: 'CONTRACTOR_ONLY', message: 'Seul l’Artisan titulaire du lot demande un paiement.' };
  if (hint === 'payment_request_closed') return { status: 409, code: 'CLOSED', message: 'Cette demande de paiement a déjà été traitée. La liste a été rechargée.' };
  if (hint === 'payment_request_over') return { status: 409, code: 'OVER_BALANCE', message: 'Ce montant dépasse ce qui reste à demander sur ce lot. Pour des travaux en plus, faites d’abord accepter une modification.' };
  if (hint === 'payment_request_rib') return { status: 400, code: 'BAD_REQUEST', message: 'RIB invalide : vérifiez les 20 chiffres.' };
  if (hint === 'payment_request_installment') return { status: 409, code: 'INSTALLMENT', message: 'Le Client conteste cette échéance. Répondez-lui d’abord dans les conditions.' };
  if (hint === 'payment_request_installment_over') return { status: 409, code: 'INSTALLMENT', message: 'Cette échéance a déjà été demandée. Le montant dépasse ce qui en reste.' };
  if (hint === 'payment_request_link') return { status: 400, code: 'BAD_REQUEST', message: 'Lien refusé : collez un lien de paiement Konnect ou Flouci.' };
  if (hint === 'payment_check_role') return { status: 403, code: 'FORBIDDEN', message: 'Cet avis revient au Gestionnaire du chantier.' };
  if (hint === 'payment_check_note') return { status: 400, code: 'BAD_REQUEST', message: 'Écrivez votre remarque, en 5 caractères au moins.' };
  if (hint === 'payment_check_closed') return { status: 409, code: 'CLOSED', message: 'Cette étape a déjà été traitée. La liste a été rechargée.' };
  if (hint === 'payment_held_role') return { status: 403, code: 'FORBIDDEN', message: 'Cette confirmation revient à une autre personne.' };
  if (hint === 'payment_held_closed') return { status: 409, code: 'CLOSED', message: 'Ce dépôt a changé entre-temps. Rechargez la page.' };
  if (hint === 'payment_held_proposal') return { status: 409, code: 'PROPOSAL', message: 'Une proposition attend une réponse sur ce lot. Répondez d’abord, puis déposez l’argent.' };
  if (hint === 'payment_held_mode') return { status: 409, code: 'HELD', message: 'Sur ce lot, l’argent passe par l’intermédiaire choisi : aucun virement direct à demander.' };
  if (hint === 'payment_held_recorded') return { status: 409, code: 'HELD', message: 'Ce versement a été enregistré par l’équipe D.A.O. : contactez-la pour le corriger.' };
  if (hint === 'payment_held_reference') return { status: 400, code: 'BAD_REQUEST', message: 'Écrivez la référence du virement, en 3 caractères au moins.' };
  if (error?.code === '42501') return { status: 403, code: 'FORBIDDEN', message: 'Les versements sont réservés au Client, à l’Artisan titulaire du lot et au gestionnaire du chantier.' };
  if (error?.code === 'P0002') return { status: 404, code: 'NOT_FOUND', message: 'Lot attribué ou versement introuvable.' };
  if (error?.code === '23505') return { status: 409, code: 'CLOSED', message: 'Ce versement a déjà été traité. La liste a été rechargée.' };
  if (['22023', '22P02', '23503', '23514'].includes(error?.code)) return { status: 400, code: 'BAD_REQUEST', message: 'Demande refusée : montant, date, motif ou justificatif invalide.' };
  return { status: 503, code: 'UNAVAILABLE', message: UNAVAILABLE };
}

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const realDate = (value: string) => DATE.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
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

  if (action === 'held_declare') {
    const { installmentNo: no, amountMillimes: amount, reference } = input;
    if (!Number.isInteger(no) || (no as number) < 1 || (no as number) > 100 || typeof amount !== 'string' || !MILLIMES.test(amount) || typeof reference !== 'string' || !/^DAO-[0-9A-F]{8}$/.test(reference)) return null;
    return { action, key: idempotencyKey, input: { ...out, installmentNo: no, amountMillimes: amount, reference } };
  }
  if (action === 'held_ready') {
    const { accountHolder, rib } = input;
    if (typeof accountHolder !== 'string' || accountHolder.trim().length < 2 || accountHolder.trim().length > 120 || typeof rib !== 'string' || rib.length > 40) return null;
    return { action, key: idempotencyKey, input: { ...out, accountHolder: accountHolder.trim(), rib: rib.replace(/\s/g, '') } };
  }
  if (action === 'held_receive' || action === 'held_release' || action === 'held_return') {
    const { reference, date } = input;
    if (typeof reference !== 'string' || reference.trim().length < 3 || reference.trim().length > 80 || typeof date !== 'string' || !realDate(date)) return null;
    return { action, key: idempotencyKey, input: { ...out, reference: reference.trim(), date } };
  }

  if (action === 'declare' || action === 'correct' || action === 'request') {
    const amount = typeof input.amountMillimes === 'number' && Number.isSafeInteger(input.amountMillimes) ? String(input.amountMillimes) : input.amountMillimes;
    if (typeof amount !== 'string' || !MILLIMES.test(amount) || BigInt(amount) > BigInt('100000000000000')) return null;
    if (!KINDS.includes(input.kind as string)) return null;
    Object.assign(out, { kind: input.kind, amountMillimes: amount });
    if (input.installmentNo != null) {
      if (!Number.isInteger(input.installmentNo) || (input.installmentNo as number) < 1 || (input.installmentNo as number) > 100) return null;
      out.installmentNo = input.installmentNo;
    }
  }
  if (action === 'request') {
    const { label, accountHolder, rib, paymentLink } = input;
    if (typeof label !== 'string' || label.trim().length < 3 || label.trim().length > 200) return null;
    if (paymentLink != null && paymentLink !== '') {
      if (typeof paymentLink !== 'string' || paymentLink.length > 500 || !PAYMENT_LINK.test(paymentLink.trim())) return null;
      out.paymentLink = paymentLink.trim();
    }
    out.label = label.trim();
    // Avec un lien de paiement, le compte bancaire est facultatif ; sinon titulaire et RIB vont ensemble.
    const noAccount = [accountHolder, rib].every(value => value == null || value === '');
    if (!(noAccount && out.paymentLink)) {
      if (typeof accountHolder !== 'string' || accountHolder.trim().length < 2 || accountHolder.trim().length > 120) return null;
      if (typeof rib !== 'string' || rib.length > 40) return null;
      // Une clé fausse est refusée par la base avec un message précis.
      Object.assign(out, { accountHolder: accountHolder.trim(), rib: rib.replace(/\s/g, '') });
    }
  }
  if (action === 'declare' || action === 'correct') {
    if (!METHODS.includes(input.method as string)) return null;
    if (typeof input.paidOn !== 'string' || !realDate(input.paidOn)) return null;
    Object.assign(out, { paidOn: input.paidOn, method: input.method });
    if (input.note != null && input.note !== '') {
      if (typeof input.note !== 'string' || input.note.trim().length > 500) return null;
      if (input.note.trim()) out.note = input.note.trim();
    }
    if (input.requestId != null) {
      const requestId = id(input.requestId);
      if (!requestId) return null;
      out.requestId = requestId;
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
  if (input.note != null && input.note !== '' && (action.startsWith('check_') || action.startsWith('held_'))) {
    if (typeof input.note !== 'string' || input.note.trim().length < 5 || input.note.trim().length > 1000) return null;
    out.note = input.note.trim();
  } else if (NOTE_REQUIRED.includes(action)) return null;
  if (input.reason != null && input.reason !== '') {
    if (typeof input.reason !== 'string' || input.reason.trim().length < 5 || input.reason.trim().length > 2000) return null;
    out.reason = input.reason.trim();
  } else if (REASON_REQUIRED.includes(action)) return null;
  return { action, key: idempotencyKey, input: out };
}

export function createLotPaymentsHandler(db: RpcDb, resolveActor: (authorization: string | null) => Promise<{ id: string } | null>,
  photoUrls: (documentIds: string[]) => Promise<Record<string, string>> = async () => ({})) {
  const fail = (status: number, code: string, error: string, extra: Record<string, string> = {}) =>
    Response.json({ error, code }, { status, headers: { ...headers, ...extra } });
  const rpcError = (error: any) => { const mapped = lotPaymentErrorMessage(error); return fail(mapped.status, mapped.code, mapped.message); };

  return async (request: Request) => {
    try {
      if (!await resolveActor(request.headers.get('authorization'))) return fail(401, 'UNAUTHENTICATED', 'Authentification requise.');
      if (request.method === 'GET') {
        const url = new URL(request.url);
        const keys = [...url.searchParams.keys()];
        // Deux listes de l'équipe : étapes à vérifier (`checks`) et argent confié (`held`).
        const held = url.searchParams.get('held'), checks = url.searchParams.get('checks') ?? held;
        if (keys.length === 1 && checks !== null) {
          if (checks !== 'all' && !UUID.test(checks)) return fail(400, 'BAD_REQUEST', 'Paramètres invalides.');
          const { data, error } = await db.rpc(held !== null ? 'held_payments_v1' : 'lot_payment_checks_v1', { [held !== null ? 'p_deposit_id' : 'p_request_id']: checks === 'all' ? null : checks.toLowerCase() });
          if (error) return rpcError(error);
          const rows = (data as any)?.rows;
          if (!Array.isArray(rows)) return fail(503, 'UNAVAILABLE', UNAVAILABLE);
          // La base a déjà vérifié le Gestionnaire et choisi les seules photos utiles.
          const photos = rows.flatMap((row: any) => row.photos ?? []);
          const urls = photos.length ? await photoUrls(photos.map((photo: any) => photo.documentId)) : {};
          for (const photo of photos) photo.url = urls[photo.documentId] ?? null;
          return Response.json({ data: { rows } }, { headers });
        }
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
      const { data, error } = await db.rpc(rpcName(command.action), { p_action: command.action, p_input: command.input, p_idempotency_key: command.key });
      if (error) return rpcError(error);
      if (!data) return fail(503, 'UNAVAILABLE', UNAVAILABLE);
      return Response.json({ data }, { headers });
    } catch {
      return fail(503, 'UNAVAILABLE', UNAVAILABLE);
    }
  };
}

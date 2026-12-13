// #577 — API JWT des ouvrages du chantier (occurrences Lot → Sous-lot facultatif → Ouvrage).
// Toute règle (droits, verrou après publication, version du référentiel) est appliquée en base ;
// ce handler ne fait que valider la forme et traduire les erreurs en messages lisibles.
type RpcDb = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: any }> };

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9._:-]{8,100}$/;
const ACTIONS = ['add', 'update', 'remove', 'link_takeoff'] as const;
type Action = typeof ACTIONS[number];
/** #619 E2 — commandes groupées (jusqu'à 500 occurrences, tout ou rien). */
export const BULK_ACTIONS = ['add_many', 'move_many', 'remove_many', 'duplicate'] as const;
export type BulkAction = typeof BULK_ACTIONS[number];
export const BULK_MAX_ITEMS = 500;
const MAX_BODY = 256_000;

const LOCK_MESSAGES: Record<string, string> = {
  published: 'Ce lot a déjà été publié : ses ouvrages sont figés dans la version envoyée aux Artisans. Une correction passe par la revue D.A.O.',
  awarded: 'Ce lot est attribué : ses ouvrages ne sont plus modifiables.',
  project_in_review: 'Le dossier est en revue D.A.O. : les ouvrages redeviennent modifiables si des corrections sont demandées.',
  project_not_draft: 'Le chantier n’est plus en préparation : les ouvrages ne sont plus modifiables.',
  request_closed: 'Ce lot n’est plus ouvert : ses ouvrages ne sont plus modifiables.',
};

export function workItemErrorMessage(error: any): { status: number; code: string; message: string } {
  const hint = String(error?.hint ?? '');
  if (error?.code === '42501') return { status: 403, code: 'FORBIDDEN', message: 'Seul le Client propriétaire du chantier peut modifier ses ouvrages.' };
  if (error?.code === 'P0002') return { status: 404, code: 'NOT_FOUND', message: 'Ouvrage, lot ou métré introuvable.' };
  if (error?.code === '40001') return { status: 409, code: 'CONFLICT', message: 'Cet ouvrage a été modifié entre-temps. La liste a été rechargée.' };
  if (error?.code === '23505') return { status: 409, code: 'CONFLICT', message: 'Un métré porte déjà ce nom sur cet ouvrage.' };
  if (hint.startsWith('work_items_locked:')) return { status: 409, code: 'LOCKED', message: LOCK_MESSAGES[hint.slice(18)] ?? 'Ce lot n’est plus modifiable.' };
  if (hint === 'work_item_has_takeoffs') return { status: 409, code: 'HAS_TAKEOFFS', message: 'Cet ouvrage a déjà des métrés : il reste dans le lot pour conserver leur historique.' };
  const line = /^item:(\d+)$/.exec(String(error?.details ?? error?.detail ?? ''));
  if (hint === 'unknown_unit') return { status: 400, code: 'UNKNOWN_UNIT', message: `Unité inconnue${line ? ` (ligne ${line[1]} de la sélection)` : ''} : rien n’a été enregistré.` };
  if (line && ['22023', '22P02'].includes(error?.code)) return { status: 400, code: 'BAD_REQUEST', message: `Ligne ${line[1]} refusée : ouvrage, sous-lot ou libellé invalide. Rien n’a été enregistré.` };
  if (error?.code === '22023' && String(error?.message) === 'nothing to change') return { status: 400, code: 'NOTHING_TO_CHANGE', message: 'Les ouvrages sélectionnés sont déjà à cet endroit.' };
  if (['22023', '22P02', '23503', '23514'].includes(error?.code)) return { status: 400, code: 'BAD_REQUEST', message: 'Demande refusée : ouvrage, sous-lot ou libellé invalide.' };
  return { status: 503, code: 'UNAVAILABLE', message: 'Ouvrages du chantier temporairement indisponibles.' };
}

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const uuidOrNull = (value: unknown) => value === null || value === undefined || value === '' || (typeof value === 'string' && UUID.test(value));

/** Valide la forme d'une commande et renvoie l'entrée normalisée (identifiants en minuscules). */
export function normalizeWorkItemCommand(body: unknown): { action: Action; input: Record<string, unknown>; key: string } | null {
  if (!isObject(body)) return null;
  const { action: rawAction, idempotencyKey, ...input } = body;
  if (!ACTIONS.includes(rawAction as Action) || typeof idempotencyKey !== 'string' || !KEY.test(idempotencyKey)) return null;
  const action = rawAction as Action;
  const lower = (value: unknown) => typeof value === 'string' && value ? value.toLowerCase() : null;
  if (action === 'add') {
    if (Object.keys(input).some(key => !['requestId', 'items'].includes(key)) || typeof input.requestId !== 'string' || !UUID.test(input.requestId)
      || !Array.isArray(input.items) || input.items.length < 1 || input.items.length > 50) return null;
    const items: Record<string, unknown>[] = [];
    for (const item of input.items) {
      if (!isObject(item) || Object.keys(item).some(key => !['subLotId', 'workId', 'label', 'confirmation'].includes(key))) return null;
      if (!uuidOrNull(item.subLotId) || !uuidOrNull(item.workId)) return null;
      if (item.confirmation != null && item.confirmation !== 'selected' && item.confirmation !== 'to_confirm') return null;
      if (item.workId) { if (item.label != null) return null; }
      else if (typeof item.label !== 'string' || item.label.trim().length < 2 || item.label.trim().length > 200) return null;
      items.push({ subLotId: lower(item.subLotId), ...(item.workId ? { workId: lower(item.workId) } : { label: String(item.label).trim() }),
        confirmation: item.confirmation ?? 'selected' });
    }
    return { action, key: idempotencyKey, input: { requestId: input.requestId.toLowerCase(), items } };
  }
  if (action === 'link_takeoff') {
    if (Object.keys(input).some(key => !['takeoffId', 'itemId'].includes(key))
      || typeof input.takeoffId !== 'string' || !UUID.test(input.takeoffId) || typeof input.itemId !== 'string' || !UUID.test(input.itemId)) return null;
    return { action, key: idempotencyKey, input: { takeoffId: input.takeoffId.toLowerCase(), itemId: input.itemId.toLowerCase() } };
  }
  const allowed = action === 'remove' ? ['itemId', 'expectedRevision'] : ['itemId', 'expectedRevision', 'subLotId', 'confirmation', 'label'];
  if (Object.keys(input).some(key => !allowed.includes(key)) || typeof input.itemId !== 'string' || !UUID.test(input.itemId)
    || !Number.isSafeInteger(input.expectedRevision) || Number(input.expectedRevision) < 1) return null;
  const out: Record<string, unknown> = { itemId: input.itemId.toLowerCase(), expectedRevision: input.expectedRevision };
  if (action === 'update') {
    if ('subLotId' in input) { if (!uuidOrNull(input.subLotId)) return null; out.subLotId = lower(input.subLotId); }
    if ('confirmation' in input) { if (input.confirmation !== 'selected' && input.confirmation !== 'to_confirm') return null; out.confirmation = input.confirmation; }
    if ('label' in input) { if (typeof input.label !== 'string' || input.label.trim().length < 2 || input.label.trim().length > 200) return null; out.label = input.label.trim(); }
    if (Object.keys(out).length === 2) return null;
  }
  return { action, key: idempotencyKey, input: out };
}

const ITEM = (value: unknown) => typeof value === 'string' && UUID.test(value);

/** Valide la forme d'une commande groupée ; la base revérifie tout (droits, verrous, référentiel). */
export function normalizeBulkWorkItemCommand(body: unknown): { action: BulkAction; input: Record<string, unknown>; key: string } | null {
  if (!isObject(body)) return null;
  const { action: rawAction, idempotencyKey, ...input } = body;
  if (!BULK_ACTIONS.includes(rawAction as BulkAction) || typeof idempotencyKey !== 'string' || !KEY.test(idempotencyKey)) return null;
  const action = rawAction as BulkAction;
  const items = input.items;
  if (!Array.isArray(items) || items.length < 1 || items.length > BULK_MAX_ITEMS || !items.every(isObject)) return null;
  const lower = (value: unknown) => typeof value === 'string' && value ? value.toLowerCase() : null;
  const allowedTop = action === 'add_many' ? ['requestId', 'items', 'origin', 'source'] : action === 'remove_many' ? ['items'] : ['items', 'requestId', 'subLotId'];
  if (Object.keys(input).some(key => !allowedTop.includes(key))) return null;
  const out: Record<string, unknown> = {};
  if ('requestId' in input) { if (!ITEM(input.requestId)) return null; out.requestId = lower(input.requestId); }
  if ((action === 'add_many' || action === 'move_many') && !out.requestId) return null;
  if ('subLotId' in input) { if (!uuidOrNull(input.subLotId) || !out.requestId) return null; out.subLotId = lower(input.subLotId); }
  if (action === 'move_many' && !('subLotId' in input)) out.subLotId = null;
  if (action === 'add_many') {
    const origin = input.origin ?? 'manual';
    if (origin !== 'manual' && origin !== 'import') return null;
    out.origin = origin;
    if (input.source !== undefined) {
      const source = input.source;
      if (origin !== 'import' || !isObject(source) || Object.keys(source).some(key => !['kind', 'name'].includes(key))
        || (source.kind !== 'paste' && source.kind !== 'csv') || (source.name !== undefined && (typeof source.name !== 'string' || source.name.length > 120))) return null;
      out.source = source.name === undefined ? { kind: source.kind } : { kind: source.kind, name: source.name };
    }
    const list: Record<string, unknown>[] = [];
    for (const item of items as Record<string, unknown>[]) {
      if (Object.keys(item).some(key => !['subLotId', 'workId', 'label', 'unitCode', 'confirmation', 'line'].includes(key))) return null;
      if (!uuidOrNull(item.subLotId) || !uuidOrNull(item.workId)) return null;
      if (item.confirmation != null && item.confirmation !== 'selected' && item.confirmation !== 'to_confirm') return null;
      if (item.line !== undefined && (!Number.isSafeInteger(item.line) || Number(item.line) < 1)) return null;
      const entry: Record<string, unknown> = { subLotId: lower(item.subLotId), confirmation: item.confirmation ?? 'selected' };
      if (item.workId) {
        if (item.label != null || item.unitCode != null) return null;
        entry.workId = lower(item.workId);
      } else {
        if (typeof item.label !== 'string' || item.label.trim().length < 2 || item.label.trim().length > 200) return null;
        entry.label = item.label.trim();
        if (item.unitCode != null) { if (typeof item.unitCode !== 'string' || !/^[a-z0-9_]{1,16}$/.test(item.unitCode)) return null; entry.unitCode = item.unitCode; }
      }
      if (item.line !== undefined) entry.line = item.line;
      list.push(entry);
    }
    out.items = list;
    return { action, key: idempotencyKey, input: out };
  }
  const list: Record<string, unknown>[] = []; const seen = new Set<string>();
  for (const item of items as Record<string, unknown>[]) {
    const allowed = action === 'duplicate' ? ['itemId'] : ['itemId', 'expectedRevision'];
    if (Object.keys(item).some(key => !allowed.includes(key)) || !ITEM(item.itemId)) return null;
    const id = String(item.itemId).toLowerCase(); if (seen.has(id)) return null; seen.add(id);
    if (action === 'duplicate') { list.push({ itemId: id }); continue; }
    if (!Number.isSafeInteger(item.expectedRevision) || Number(item.expectedRevision) < 1) return null;
    list.push({ itemId: id, expectedRevision: item.expectedRevision });
  }
  out.items = list;
  return { action, key: idempotencyKey, input: out };
}

export function createProjectWorkItemsHandler(db: RpcDb, resolveActor: (authorization: string | null) => Promise<{ id: string } | null>) {
  const fail = (status: number, code: string, error: string, extra: Record<string, string> = {}) =>
    Response.json({ error, code }, { status, headers: { ...headers, ...extra } });
  const rpcError = (error: any) => { const mapped = workItemErrorMessage(error); return fail(mapped.status, mapped.code, mapped.message); };

  return async (request: Request) => {
    try {
      if (!await resolveActor(request.headers.get('authorization'))) return fail(401, 'UNAUTHENTICATED', 'Authentification requise.');
      const url = new URL(request.url);
      if (request.method === 'GET') {
        const view = url.searchParams.get('view');
        if (view === 'summary' || view === 'page') {
          // #619 E1 — lectures paginées (F2) : synthèse sans ouvrages ou une page filtrée avec curseur.
          const allowed = view === 'summary' ? ['project_id', 'view'] : ['project_id', 'view', 'request_id', 'sub_lot_id', 'confirmation', 'origin', 'q', 'limit', 'cursor'];
          const projectId = url.searchParams.get('project_id') ?? '';
          if ([...url.searchParams.keys()].some(key => !allowed.includes(key)) || !UUID.test(projectId)) return fail(400, 'BAD_REQUEST', 'Paramètres invalides.');
          if (view === 'summary') {
            const { data, error } = await db.rpc('project_work_items_summary_v1', { p_project_id: projectId.toLowerCase() });
            if (error) return rpcError(error);
            return data ? Response.json({ data }, { headers }) : fail(503, 'UNAVAILABLE', 'Ouvrages du chantier temporairement indisponibles.');
          }
          const query: Record<string, unknown> = {};
          const get = (name: string) => url.searchParams.get(name) || undefined;
          const requestId = get('request_id'); const subLot = get('sub_lot_id'); const conf = get('confirmation'); const origin = get('origin'); const text = get('q');
          if (requestId) { if (!UUID.test(requestId)) return fail(400, 'BAD_REQUEST', 'Paramètres invalides.'); query.requestId = requestId.toLowerCase(); }
          if (subLot) { if (subLot !== 'none' && !UUID.test(subLot)) return fail(400, 'BAD_REQUEST', 'Paramètres invalides.'); query.subLotId = subLot.toLowerCase(); }
          if (conf) { if (conf !== 'selected' && conf !== 'to_confirm') return fail(400, 'BAD_REQUEST', 'Paramètres invalides.'); query.confirmation = conf; }
          if (origin) { if (!['assistant', 'manual', 'import'].includes(origin)) return fail(400, 'BAD_REQUEST', 'Paramètres invalides.'); query.origin = origin; }
          if (text) { if (text.length > 100) return fail(400, 'BAD_REQUEST', 'Paramètres invalides.'); query.q = text; }
          const limit = get('limit'); if (limit) { const n = Number(limit); if (!Number.isInteger(n) || n < 1 || n > 500) return fail(400, 'BAD_REQUEST', 'Paramètres invalides.'); query.limit = n; }
          const cursor = get('cursor');
          if (cursor) {
            try { const c = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')); if (!isObject(c) || Object.keys(c).sort().join() !== 'ic,id,ord,rc,rid') throw new Error(); query.cursor = c; }
            catch { return fail(400, 'BAD_REQUEST', 'Paramètres invalides.'); }
          }
          const { data, error } = await db.rpc('project_work_items_page_v1', { p_project_id: projectId.toLowerCase(), p_query: query });
          if (error) return rpcError(error);
          if (!data) return fail(503, 'UNAVAILABLE', 'Ouvrages du chantier temporairement indisponibles.');
          const next = (data as any).nextCursor;
          return Response.json({ data: { ...(data as object), nextCursor: next ? Buffer.from(JSON.stringify(next)).toString('base64url') : null } }, { headers });
        }
        const keys = [...url.searchParams.keys()];
        if (keys.some(key => !['project_id', 'item_id'].includes(key)) || url.searchParams.getAll('project_id').length + url.searchParams.getAll('item_id').length !== 1) {
          return fail(400, 'BAD_REQUEST', 'Paramètres invalides.');
        }
        const itemId = url.searchParams.get('item_id'); const projectId = url.searchParams.get('project_id');
        const target = itemId ?? projectId ?? '';
        if (!UUID.test(target)) return fail(400, 'BAD_REQUEST', 'Identifiant invalide.');
        const { data, error } = itemId
          ? await db.rpc('project_work_item_history_v1', { p_item_id: target.toLowerCase() })
          : await db.rpc('project_work_items_snapshot_v1', { p_project_id: target.toLowerCase() });
        if (error) return rpcError(error);
        if (!data) return fail(503, 'UNAVAILABLE', 'Ouvrages du chantier temporairement indisponibles.');
        return Response.json({ data }, { headers });
      }
      if (request.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.', { Allow: 'GET, POST' });
      const raw = await request.text();
      if (raw.length > MAX_BODY) return fail(413, 'PAYLOAD_TOO_LARGE', 'Commande trop volumineuse.');
      let body: unknown;
      try { body = JSON.parse(raw); } catch { return fail(400, 'BAD_REQUEST', 'Corps JSON invalide.'); }
      if (isObject(body) && BULK_ACTIONS.includes(body.action as BulkAction)) {
        const bulk = normalizeBulkWorkItemCommand(body);
        if (!bulk) return fail(400, 'BAD_REQUEST', 'Commande groupée invalide.');
        const { data, error } = await db.rpc('project_work_item_bulk_v1', { p_action: bulk.action, p_input: bulk.input, p_idempotency_key: bulk.key });
        if (error) return rpcError(error);
        if (!data) return fail(503, 'UNAVAILABLE', 'Ouvrages du chantier temporairement indisponibles.');
        return Response.json({ data }, { headers });
      }
      if (raw.length > 32_000) return fail(413, 'PAYLOAD_TOO_LARGE', 'Commande trop volumineuse.');
      const command = normalizeWorkItemCommand(body);
      if (!command) return fail(400, 'BAD_REQUEST', 'Commande d’ouvrage invalide.');
      const { data, error } = await db.rpc('project_work_item_command_v1', { p_action: command.action, p_input: command.input, p_idempotency_key: command.key });
      if (error) return rpcError(error);
      if (!data) return fail(503, 'UNAVAILABLE', 'Ouvrages du chantier temporairement indisponibles.');
      return Response.json({ data }, { headers });
    } catch {
      return fail(503, 'UNAVAILABLE', 'Ouvrages du chantier temporairement indisponibles.');
    }
  };
}

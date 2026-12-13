// #619 S1 — API JWT des emplacements d'un chantier (axe « Où » facultatif, sans limite de niveaux).
// Toute règle (droits, verrou des ouvrages publiés, chemins) est appliquée en base ; ce handler ne fait
// que valider la forme et traduire les erreurs. L'axe spatial n'étend jamais les droits (PILOT 14 S1).
type RpcDb = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: any }> };

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9._:-]{8,100}$/;
const ACTIONS = ['create', 'rename', 'move', 'reorder', 'retire', 'rename_level', 'assign_items', 'link'] as const;
const KINDS = ['takeoff', 'site_log_event', 'site_log_evidence', 'technical_reserve', 'native_activity'];
type Action = typeof ACTIONS[number];

export function locationErrorMessage(error: any): { status: number; code: string; message: string } {
  const hint = String(error?.hint ?? '');
  if (error?.code === '42501') return { status: 403, code: 'FORBIDDEN', message: 'Vous n’avez pas accès aux emplacements de ce chantier.' };
  if (error?.code === 'P0002') return { status: 404, code: 'NOT_FOUND', message: 'Emplacement, ouvrage ou chantier introuvable.' };
  if (error?.code === '40001') return { status: 409, code: 'CONFLICT', message: 'Les emplacements ont changé entre-temps. La liste a été rechargée.' };
  if (hint.startsWith('work_items_locked:')) return { status: 409, code: 'LOCKED', message: 'Ce lot est publié, attribué ou en revue : ses ouvrages ne peuvent plus être classés.' };
  if (error?.code === '23514') return { status: 409, code: 'CONFLICT', message: 'Cet emplacement est retiré : il ne peut plus changer.' };
  if (['22023', '22P02', '23503'].includes(error?.code)) return { status: 400, code: 'BAD_REQUEST', message: 'Demande refusée : emplacement, nom ou ouvrage invalide.' };
  return { status: 503, code: 'UNAVAILABLE', message: 'Emplacements du chantier temporairement indisponibles.' };
}

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const uuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
const uuidOrNull = (value: unknown) => value === null || value === undefined || value === '' || uuid(value);
const lower = (value: unknown) => typeof value === 'string' && value ? value.toLowerCase() : null;
const name = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim().length >= 1 && value.trim().length <= max;

/** Valide la forme d'une commande et renvoie l'entrée normalisée (identifiants en minuscules, noms rognés). */
export function normalizeLocationCommand(body: unknown): { action: Action; input: Record<string, unknown>; key: string } | null {
  if (!isObject(body)) return null;
  const { action: rawAction, idempotencyKey, ...input } = body;
  if (!ACTIONS.includes(rawAction as Action) || typeof idempotencyKey !== 'string' || !KEY.test(idempotencyKey)) return null;
  const action = rawAction as Action; const keys = Object.keys(input);
  const only = (allowed: string[]) => keys.every(key => allowed.includes(key));
  const revision = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 1;
  if (action === 'create') {
    if (!only(['projectId', 'parentId', 'names']) || !uuid(input.projectId) || !uuidOrNull(input.parentId)
      || !Array.isArray(input.names) || input.names.length < 1 || input.names.length > 200 || !input.names.every(n => name(n, 120))) return null;
    return { action, key: idempotencyKey, input: { projectId: String(input.projectId).toLowerCase(), parentId: lower(input.parentId), names: (input.names as string[]).map(n => n.trim()) } };
  }
  if (action === 'rename' || action === 'move' || action === 'retire') {
    if (!only(['locationId', 'expectedRevision', 'name', 'parentId']) || !uuid(input.locationId) || !revision(input.expectedRevision)) return null;
    const out: Record<string, unknown> = { locationId: input.locationId.toLowerCase(), expectedRevision: input.expectedRevision };
    if (action === 'rename') { if (!name(input.name, 120) || 'parentId' in input) return null; out.name = input.name.trim(); }
    else if (action === 'move') { if (!('parentId' in input) || !uuidOrNull(input.parentId) || 'name' in input) return null; out.parentId = lower(input.parentId); }
    else if ('name' in input || 'parentId' in input) return null;
    return { action, key: idempotencyKey, input: out };
  }
  if (action === 'reorder') {
    if (!only(['projectId', 'parentId', 'orderedIds']) || !uuid(input.projectId) || !uuidOrNull(input.parentId)
      || !Array.isArray(input.orderedIds) || input.orderedIds.length < 1 || input.orderedIds.length > 1000 || !input.orderedIds.every(uuid)) return null;
    return { action, key: idempotencyKey, input: { projectId: input.projectId.toLowerCase(), parentId: lower(input.parentId), orderedIds: (input.orderedIds as string[]).map(id => id.toLowerCase()) } };
  }
  if (action === 'rename_level') {
    if (!only(['projectId', 'depth', 'label']) || !uuid(input.projectId) || !Number.isSafeInteger(input.depth) || Number(input.depth) < 0 || Number(input.depth) > 99
      || !(input.label === null || input.label === '' || name(input.label, 60))) return null;
    return { action, key: idempotencyKey, input: { projectId: input.projectId.toLowerCase(), depth: input.depth, label: typeof input.label === 'string' ? input.label.trim() : null } };
  }
  if (action === 'link') {
    // #619 S3 : rattacher (ou détacher si locationId est nul) des métrés, événements du carnet, justificatifs, réserves, activités.
    if (!only(['projectId', 'kind', 'subjectIds', 'locationId']) || !uuid(input.projectId) || !KINDS.includes(String(input.kind)) || !uuidOrNull(input.locationId)
      || !Array.isArray(input.subjectIds) || input.subjectIds.length < 1 || input.subjectIds.length > 500 || !input.subjectIds.every(uuid)) return null;
    return { action, key: idempotencyKey, input: { projectId: input.projectId.toLowerCase(), kind: input.kind, locationId: lower(input.locationId), subjectIds: (input.subjectIds as string[]).map(id => id.toLowerCase()) } };
  }
  if (!only(['projectId', 'locationId', 'itemIds']) || !uuid(input.projectId) || !uuidOrNull(input.locationId)
    || !Array.isArray(input.itemIds) || input.itemIds.length < 1 || input.itemIds.length > 500 || !input.itemIds.every(uuid)) return null;
  return { action, key: idempotencyKey, input: { projectId: input.projectId.toLowerCase(), locationId: lower(input.locationId), itemIds: (input.itemIds as string[]).map(id => id.toLowerCase()) } };
}

export function createProjectLocationsHandler(db: RpcDb, resolveActor: (authorization: string | null) => Promise<{ id: string } | null>) {
  const fail = (status: number, code: string, error: string, extra: Record<string, string> = {}) =>
    Response.json({ error, code }, { status, headers: { ...headers, ...extra } });
  const rpcError = (error: any) => { const mapped = locationErrorMessage(error); return fail(mapped.status, mapped.code, mapped.message); };

  return async (request: Request) => {
    try {
      if (!await resolveActor(request.headers.get('authorization'))) return fail(401, 'UNAUTHENTICATED', 'Authentification requise.');
      const url = new URL(request.url);
      if (request.method === 'GET') {
        const keys = [...url.searchParams.keys()];
        const projectId = url.searchParams.get('project_id'); const locationId = url.searchParams.get('location_id');
        if (url.searchParams.get('links') === 'true') {
          // #619 S3 : sujets rattachés, filtrables par sous-arbre (`under`) et par type (`kind`), curseur opaque.
          const kind = url.searchParams.get('kind'); const under = url.searchParams.get('under'); const limit = url.searchParams.get('limit'); const cursor = url.searchParams.get('cursor');
          if (keys.some(key => !['project_id', 'links', 'kind', 'under', 'limit', 'cursor'].includes(key)) || !projectId || !UUID.test(projectId)
            || (kind && !KINDS.includes(kind)) || (under && !UUID.test(under)) || (limit && !/^[0-9]{1,3}$/.test(limit))) return fail(400, 'BAD_REQUEST', 'Paramètres invalides.');
          let parsed: unknown = null;
          if (cursor) { try { parsed = JSON.parse(cursor); } catch { return fail(400, 'BAD_REQUEST', 'Curseur invalide.'); } }
          const query: Record<string, unknown> = {};
          if (kind) query.kind = kind; if (under) query.locationId = under.toLowerCase(); if (limit) query.limit = Number(limit); if (parsed) query.cursor = parsed;
          const { data, error } = await db.rpc('project_location_links_v1', { p_project_id: projectId.toLowerCase(), p_query: query });
          if (error) return rpcError(error);
          return data ? Response.json({ data }, { headers }) : fail(503, 'UNAVAILABLE', 'Emplacements du chantier temporairement indisponibles.');
        }
        if (keys.some(key => !['project_id', 'location_id', 'parent_id', 'q', 'include_retired'].includes(key)) || Boolean(projectId) === Boolean(locationId)) return fail(400, 'BAD_REQUEST', 'Paramètres invalides.');
        if (locationId) {
          if (keys.length !== 1 || !UUID.test(locationId)) return fail(400, 'BAD_REQUEST', 'Identifiant invalide.');
          const { data, error } = await db.rpc('project_location_history_v1', { p_location_id: locationId.toLowerCase() });
          if (error) return rpcError(error);
          return data ? Response.json({ data }, { headers }) : fail(503, 'UNAVAILABLE', 'Emplacements du chantier temporairement indisponibles.');
        }
        const parentId = url.searchParams.get('parent_id'); const q = url.searchParams.get('q');
        if (!UUID.test(projectId!) || (parentId && !UUID.test(parentId)) || (q && q.length > 100)) return fail(400, 'BAD_REQUEST', 'Paramètres invalides.');
        const query: Record<string, unknown> = {};
        if (parentId) query.parentId = parentId.toLowerCase();
        if (q) query.q = q;
        if (url.searchParams.get('include_retired') === 'true') query.includeRetired = true;
        const { data, error } = await db.rpc('project_locations_v1', { p_project_id: projectId!.toLowerCase(), p_query: query });
        if (error) return rpcError(error);
        return data ? Response.json({ data }, { headers }) : fail(503, 'UNAVAILABLE', 'Emplacements du chantier temporairement indisponibles.');
      }
      if (request.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.', { Allow: 'GET, POST' });
      const raw = await request.text();
      if (raw.length > 64_000) return fail(413, 'PAYLOAD_TOO_LARGE', 'Commande trop volumineuse.');
      let body: unknown;
      try { body = JSON.parse(raw); } catch { return fail(400, 'BAD_REQUEST', 'Corps JSON invalide.'); }
      const command = normalizeLocationCommand(body);
      if (!command) return fail(400, 'BAD_REQUEST', 'Commande d’emplacement invalide.');
      const { data, error } = command.action === 'link'
        ? await db.rpc('project_location_link_command_v1', { p_input: command.input, p_idempotency_key: command.key })
        : await db.rpc('project_location_command_v1', { p_action: command.action, p_input: command.input, p_idempotency_key: command.key });
      if (error) return rpcError(error);
      return data ? Response.json({ data }, { headers }) : fail(503, 'UNAVAILABLE', 'Emplacements du chantier temporairement indisponibles.');
    } catch {
      return fail(503, 'UNAVAILABLE', 'Emplacements du chantier temporairement indisponibles.');
    }
  };
}

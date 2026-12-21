// #619 C5 — API JWT des causes de retard (lecture des reports de date et enregistrement d'une cause).
// Toutes les règles (parties au lot, liste fermée, report réel, historique append-only) sont appliquées en base ;
// ce handler valide la forme et traduit les erreurs. Informatif : aucun effet contractuel ou financier.
type RpcDb = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: any }> };
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9._:-]{8,100}$/;
export const DELAY_CAUSES = ['weather', 'client_decision', 'client_payment_or_access', 'materials_supply', 'labour_availability', 'permit_authority',
  'design_change', 'scope_change', 'previous_trade', 'technical_hazard', 'force_majeure', 'other'] as const;
const KINDS = ['milestone_event', 'activity_revision'];

export function scheduleDelayErrorMessage(error: any): { status: number; code: string; message: string } {
  if (error?.hint === 'schedule_not_a_delay') return { status: 409, code: 'NOT_A_DELAY', message: 'Cette date n’a pas été reportée : aucune cause à enregistrer.' };
  if (error?.code === '42501') return { status: 403, code: 'FORBIDDEN', message: 'Seuls le Client propriétaire et l’Artisan titulaire du lot peuvent enregistrer une cause.' };
  if (error?.code === 'P0002') return { status: 404, code: 'NOT_FOUND', message: 'Report de date introuvable.' };
  if (['22023', '22P02', '23514'].includes(error?.code)) return { status: 400, code: 'BAD_REQUEST', message: 'Cause invalide : choisissez une cause de la liste (commentaire obligatoire pour « autre »).' };
  return { status: 503, code: 'UNAVAILABLE', message: 'Causes de retard temporairement indisponibles.' };
}

export function normalizeDelayCauseCommand(body: unknown): { input: Record<string, unknown>; key: string } | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const { idempotencyKey, ...input } = body as Record<string, unknown>;
  if (typeof idempotencyKey !== 'string' || !KEY.test(idempotencyKey)) return null;
  if (Object.keys(input).some(k => !['subjectKind', 'subjectId', 'cause', 'comment'].includes(k))) return null;
  if (!KINDS.includes(input.subjectKind as string) || typeof input.subjectId !== 'string' || !UUID.test(input.subjectId) || !(DELAY_CAUSES as readonly string[]).includes(input.cause as string)) return null;
  const out: Record<string, unknown> = { subjectKind: input.subjectKind, subjectId: input.subjectId.toLowerCase(), cause: input.cause };
  if (input.comment != null && input.comment !== '') {
    if (typeof input.comment !== 'string' || input.comment.trim().length < 3 || input.comment.trim().length > 1000) return null;
    out.comment = input.comment.trim();
  } else if (input.cause === 'other') return null;
  return { input: out, key: idempotencyKey };
}

export function createScheduleDelaysHandler(db: RpcDb, resolveActor: (authorization: string | null) => Promise<{ id: string } | null>) {
  const fail = (status: number, code: string, error: string, extra: Record<string, string> = {}) => Response.json({ error, code }, { status, headers: { ...headers, ...extra } });
  const rpcError = (error: any) => { const m = scheduleDelayErrorMessage(error); return fail(m.status, m.code, m.message); };
  return async (request: Request) => {
    try {
      if (!await resolveActor(request.headers.get('authorization'))) return fail(401, 'UNAUTHENTICATED', 'Authentification requise.');
      if (request.method === 'GET') {
        const url = new URL(request.url); const keys = [...url.searchParams.keys()]; const projectId = url.searchParams.get('project_id') ?? '';
        if (keys.length !== 1 || keys[0] !== 'project_id' || !UUID.test(projectId)) return fail(400, 'BAD_REQUEST', 'Paramètres invalides.');
        const { data, error } = await db.rpc('schedule_delays_v1', { p_project_id: projectId.toLowerCase() });
        if (error) return rpcError(error);
        return data ? Response.json({ data }, { headers }) : fail(503, 'UNAVAILABLE', 'Causes de retard temporairement indisponibles.');
      }
      if (request.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.', { Allow: 'GET, POST' });
      const raw = await request.text();
      if (raw.length > 8_000) return fail(413, 'PAYLOAD_TOO_LARGE', 'Commande trop volumineuse.');
      let body: unknown; try { body = JSON.parse(raw); } catch { return fail(400, 'BAD_REQUEST', 'Corps JSON invalide.'); }
      const command = normalizeDelayCauseCommand(body);
      if (!command) return fail(400, 'BAD_REQUEST', 'Cause de retard invalide.');
      const { data, error } = await db.rpc('schedule_delay_cause_command_v1', { p_input: command.input, p_idempotency_key: command.key });
      if (error) return rpcError(error);
      return data ? Response.json({ data }, { headers }) : fail(503, 'UNAVAILABLE', 'Causes de retard temporairement indisponibles.');
    } catch { return fail(503, 'UNAVAILABLE', 'Causes de retard temporairement indisponibles.'); }
  };
}

// #619 C6 — API JWT en lecture seule du budget consolidé (prévu, attribué, modifications nettes acceptées, situations).
// Droits (Client propriétaire, gestionnaire affecté) et agrégats sont calculés en base ; informatif, non contractuel.
type RpcDb = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: any }> };
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createProjectBudgetHandler(db: RpcDb, resolveActor: (authorization: string | null) => Promise<{ id: string } | null>) {
  const fail = (status: number, code: string, error: string, extra: Record<string, string> = {}) => Response.json({ error, code }, { status, headers: { ...headers, ...extra } });
  return async (request: Request) => {
    try {
      if (!await resolveActor(request.headers.get('authorization'))) return fail(401, 'UNAUTHENTICATED', 'Authentification requise.');
      if (request.method !== 'GET') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.', { Allow: 'GET' });
      const url = new URL(request.url); const keys = [...url.searchParams.keys()]; const projectId = url.searchParams.get('project_id') ?? '';
      if (keys.length !== 1 || keys[0] !== 'project_id' || !UUID.test(projectId)) return fail(400, 'BAD_REQUEST', 'Paramètres invalides.');
      const { data, error } = await db.rpc('project_budget_v1', { p_project_id: projectId.toLowerCase() });
      if (error?.code === '42501') return fail(403, 'FORBIDDEN', 'Le budget est réservé au Client propriétaire et au gestionnaire du chantier.');
      if (error || !data) return fail(503, 'UNAVAILABLE', 'Budget temporairement indisponible.');
      return Response.json({ data }, { headers });
    } catch { return fail(503, 'UNAVAILABLE', 'Budget temporairement indisponible.'); }
  };
}

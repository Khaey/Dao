const headers = { 'Cache-Control': 'private, no-store' };
const fail = (status: number, code: string, error: string) => Response.json({ error, code }, { status, headers });

/** Signal public d'une page ouverte : toujours la même réponse vide, même si la visite n'est pas comptée. */
export function createVisitHandler(record: (page: unknown, address: string | null, agent: string | null) => unknown) {
  return async (request: Request) => {
    if (request.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.');
    // Le nom d'une page tient en quelques caractères : tout corps plus long, ou de taille inconnue, est ignoré sans être lu.
    if (Number(request.headers.get('content-length') ?? NaN) <= 64) {
      const page = (await request.text()).slice(0, 65);
      record(page, request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null, request.headers.get('user-agent'));
    }
    return new Response(null, { status: 204, headers });
  };
}

/** Écran « Visites » : Admin D.A.O. uniquement, revérifié par la base. */
export function createSiteVisitsAdminHandler(db: { rpc(name: string): PromiseLike<{ data: any; error: any }> },
  resolveActor: (authorization: string | null) => Promise<{ id: string } | null>) {
  return async (request: Request) => {
    try {
      if (request.method !== 'GET') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.');
      if (!await resolveActor(request.headers.get('authorization'))) return fail(401, 'UNAUTHENTICATED', 'Authentification requise.');
      const { data, error } = await db.rpc('site_visits_admin_v1');
      if (error) return error.code === '42501' ? fail(403, 'FORBIDDEN', 'Réservé à l’Admin.') : fail(503, 'UNAVAILABLE', 'Les visites sont momentanément indisponibles.');
      return Response.json({ data }, { headers });
    } catch { return fail(503, 'UNAVAILABLE', 'Les visites sont momentanément indisponibles.'); }
  };
}

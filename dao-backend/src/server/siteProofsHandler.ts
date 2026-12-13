import { DomainError } from '../lib/errors.js';
import { SiteProofsService } from '../services/SiteProofsService.js';

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };

export function createSiteProofsHandler(
  service: SiteProofsService,
  resolveActor: (authorization: string | null) => Promise<{ id: string } | null>,
) {
  function fail(status: number, code: string, message: string, extra?: Record<string, string>) {
    return Response.json({ code, error: message }, { status, headers: { ...headers, ...extra } });
  }
  return async (request: Request) => {
    try {
      if (request.method !== 'GET') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.', { Allow: 'GET' });
      if (!await resolveActor(request.headers.get('authorization'))) return fail(401, 'UNAUTHENTICATED', 'Authentification requise.');
      const q = new URL(request.url).searchParams;
      const data = await service.gallery({
        projectId: q.get('project_id'), lotId: q.get('lot_id'), level: q.get('level'),
        beforeCreatedAt: q.get('before_created_at'), beforeId: q.get('before_id'), limit: q.get('limit'),
      });
      return Response.json({ data }, { headers });
    } catch (error: any) {
      if (error?.code === '42501') return fail(403, 'FORBIDDEN', 'Accès interdit aux preuves de ce chantier.');
      if (error instanceof DomainError || ['22023', '22P02'].includes(error?.code)) {
        return fail(400, 'BAD_REQUEST', 'Filtre ou référence de preuves invalide.');
      }
      return fail(503, 'UNAVAILABLE', 'Preuves temporairement indisponibles.');
    }
  };
}

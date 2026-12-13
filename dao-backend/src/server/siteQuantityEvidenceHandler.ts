import { DomainError } from '../lib/errors.js';
import { SiteQuantityEvidenceService } from '../services/SiteQuantityEvidenceService.js';

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };

export function createSiteQuantityEvidenceHandler(
  service: SiteQuantityEvidenceService,
  resolveActor: (authorization: string | null) => Promise<{ id: string } | null>,
) {
  function fail(status: number, code: string, message: string, extra?: Record<string, string>) {
    return Response.json({ code, error: message }, { status, headers: { ...headers, ...extra } });
  }
  return async (request: Request) => {
    try {
      if (!await resolveActor(request.headers.get('authorization'))) {
        return fail(401, 'UNAUTHENTICATED', 'Authentification requise.');
      }
      if (request.method === 'GET') {
        const url = new URL(request.url);
        if (url.searchParams.has('before') || url.searchParams.has('limit')) {
          return fail(400, 'BAD_REQUEST', 'Le rapprochement doit cibler une situation.');
        }
        const data = await service.snapshot(url.searchParams.get('project_id'),
          url.searchParams.get('situation_id'));
        return Response.json({ data }, { headers });
      }
      if (request.method !== 'POST') {
        return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.', { Allow: 'GET, POST' });
      }
      const raw = await request.text();
      if (raw.length > 16_384) return fail(413, 'PAYLOAD_TOO_LARGE', 'Commande trop volumineuse.');
      let body: unknown;
      try { body = JSON.parse(raw); } catch { return fail(400, 'BAD_REQUEST', 'Corps JSON invalide.'); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return fail(400, 'BAD_REQUEST', 'Commande invalide.');
      }
      const data = await service.command(body as Record<string, unknown>);
      return Response.json({ data }, { status: data.created ? 201 : 200, headers });
    } catch (error: any) {
      if (error?.code === '42501') return fail(403, 'FORBIDDEN', 'Accès interdit à cette situation ou à sa preuve.');
      if (error?.code === '23505' || error?.code === '23514' || error?.code === '40001') {
        return fail(409, 'CONFLICT', 'Référence ou révision modifiée. Rechargez la situation.');
      }
      if (error instanceof DomainError || ['22023','22P02','23503','22P03'].includes(error?.code)) {
        return fail(400, 'BAD_REQUEST', 'Référence ou commande de rapprochement invalide.');
      }
      return fail(503, 'UNAVAILABLE', 'Rapprochement temporairement indisponible.');
    }
  };
}

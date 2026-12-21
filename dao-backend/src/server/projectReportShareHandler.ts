// #619 C8 — Lien partageable du rapport de situation (décision d'Ahmed du 15/12/2026 : avec montants).
// Gestion JWT (Client propriétaire, gestionnaire) et lecture publique par jeton. Informatif, non contractuel.
type RpcDb = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: any }> };
const privateHeaders = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const publicHeaders = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[a-f0-9]{64}$/;
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
export type ReportMailer = { publicUrl: () => string; send(message: { to: string; title: string; url: string; expiresAt: string; amountsHidden: boolean; shareId: string }): Promise<void> };

export function normalizeReportShareCommand(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (Object.keys(b).some(k => !['action', 'projectId', 'shareId', 'days', 'hideAmounts', 'recipients'].includes(k))) return null;
  if (b.action === 'create' || b.action === 'list') {
    if (typeof b.projectId !== 'string' || !UUID.test(b.projectId)) return null;
    if (b.days !== undefined && (!Number.isInteger(b.days) || (b.days as number) < 1 || (b.days as number) > 30)) return null;
    if (b.hideAmounts !== undefined && typeof b.hideAmounts !== 'boolean') return null;
    let recipients: string[] | undefined;
    if (b.recipients !== undefined) {
      if (b.action !== 'create' || !Array.isArray(b.recipients) || b.recipients.length > 5 || b.recipients.some(r => typeof r !== 'string' || r.length > 254 || !EMAIL.test(r.trim()))) return null;
      recipients = [...new Set((b.recipients as string[]).map(r => r.trim().toLowerCase()))];
    }
    if (b.action === 'list' && (b.hideAmounts !== undefined || b.days !== undefined)) return null;
    return { action: b.action, projectId: b.projectId.toLowerCase(), ...(b.days !== undefined ? { days: b.days } : {}), ...(b.hideAmounts !== undefined ? { hideAmounts: b.hideAmounts } : {}), ...(recipients?.length ? { recipients } : {}) };
  }
  if (b.action === 'revoke') {
    if (typeof b.shareId !== 'string' || !UUID.test(b.shareId)) return null;
    return { action: 'revoke', shareId: b.shareId.toLowerCase() };
  }
  return null;
}

export function createProjectReportShareHandler(db: RpcDb, resolveActor: (authorization: string | null) => Promise<{ id: string } | null>, mailer?: ReportMailer) {
  const fail = (status: number, code: string, error: string, extra: Record<string, string> = {}) => Response.json({ error, code }, { status, headers: { ...privateHeaders, ...extra } });
  return async (request: Request) => {
    try {
      if (!await resolveActor(request.headers.get('authorization'))) return fail(401, 'UNAUTHENTICATED', 'Authentification requise.');
      if (request.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.', { Allow: 'POST' });
      const raw = await request.text();
      if (raw.length > 2_000) return fail(413, 'PAYLOAD_TOO_LARGE', 'Commande trop volumineuse.');
      let body: unknown; try { body = JSON.parse(raw); } catch { return fail(400, 'BAD_REQUEST', 'Corps JSON invalide.'); }
      const input = normalizeReportShareCommand(body);
      if (!input) return fail(400, 'BAD_REQUEST', 'Commande invalide.');
      const { data, error } = await db.rpc('project_report_share_command_v1', { p_input: input });
      if (error?.code === '42501') return fail(403, 'FORBIDDEN', 'Les liens du rapport sont réservés au Client propriétaire et au gestionnaire du chantier.');
      if (error?.hint === 'report_share_limit') return fail(409, 'LIMIT', 'Cinq liens actifs au plus : révoquez-en un avant d’en créer un nouveau.');
      if (error?.code === '22023') return fail(400, 'BAD_REQUEST', 'Commande invalide.');
      if (error || !data) return fail(503, 'UNAVAILABLE', 'Liens du rapport temporairement indisponibles.');
      const result = data as { title?: string; hideAmounts?: boolean; created?: Array<{ shareId: string; token: string; recipientEmail: string | null; expiresAt: string }> } & Record<string, unknown>;
      if (input.action !== 'create' || !Array.isArray(result.created)) return Response.json({ data }, { headers: privateHeaders });
      // Un lien par destinataire : envoyé par e-mail (jeton retiré de la réponse) ; sans destinataire, le lien est à copier.
      const created: Array<{ shareId: string; recipientEmail: string | null; token: string | null; emailSent: boolean | null }> = [];
      for (const c of result.created) {
        if (!c.recipientEmail) { created.push({ shareId: c.shareId, recipientEmail: null, token: c.token, emailSent: null }); continue; }
        let sent = false;
        try { await mailer?.send({ to: c.recipientEmail, title: result.title ?? 'Chantier', url: `${mailer.publicUrl()}/rapport/${c.token}`, expiresAt: c.expiresAt, amountsHidden: Boolean(result.hideAmounts), shareId: c.shareId }); sent = Boolean(mailer); } catch { sent = false; }
        created.push({ shareId: c.shareId, recipientEmail: c.recipientEmail, token: sent ? null : c.token, emailSent: sent });
      }
      return Response.json({ data: { ...result, created } }, { headers: privateHeaders });
    } catch { return fail(503, 'UNAVAILABLE', 'Liens du rapport temporairement indisponibles.'); }
  };
}

/** Lecture publique : le même message pour un jeton inconnu, expiré ou révoqué. */
export function createProjectReportPublicHandler(db: RpcDb) {
  const fail = (status: number, code: string, error: string) => Response.json({ error, code }, { status, headers: publicHeaders });
  return async (request: Request) => {
    try {
      if (request.method !== 'GET') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.');
      const url = new URL(request.url); const keys = [...url.searchParams.keys()]; const token = url.searchParams.get('token') ?? '';
      if (keys.length !== 1 || keys[0] !== 'token' || !TOKEN.test(token)) return fail(404, 'NOT_FOUND', 'Lien invalide, expiré ou révoqué.');
      const { data, error } = await db.rpc('project_report_by_token_v1', { p_token: token });
      if (error) return fail(503, 'UNAVAILABLE', 'Rapport temporairement indisponible.');
      if (!data) return fail(404, 'NOT_FOUND', 'Lien invalide, expiré ou révoqué.');
      return Response.json({ data }, { headers: publicHeaders });
    } catch { return fail(503, 'UNAVAILABLE', 'Rapport temporairement indisponible.'); }
  };
}

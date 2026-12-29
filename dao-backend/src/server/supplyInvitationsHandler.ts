// #1088 — Inviter son fournisseur habituel : la base décide qui peut inviter ; le serveur envoie seulement l'e-mail.
import type { SupplyInvitationEmail } from '../services/ResendEmailTransport.js';

type Db = { rpc: (name: string, input: Record<string, unknown>) => PromiseLike<{ data: any; error: any }> };
export type SupplyInvitationsPorts = { db: Db; resolveActor: (authorization: string | null) => Promise<{ id: string } | null>; sendInvitation: (input: SupplyInvitationEmail) => Promise<void> };
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (status: number, code: string, error: string) => Response.json({ error, code }, { status, headers });
const hints: Record<string, [number, string]> = {
  supply_email: [400, 'Vérifiez l’adresse e-mail.'], supply_self: [400, 'Vous ne pouvez pas vous inviter vous-même.'], supply_invited: [409, 'Cette adresse est déjà invitée.'],
  supply_limit: [429, 'Vous avez envoyé beaucoup d’invitations aujourd’hui. Réessayez demain.'], supply_closed: [409, 'Cette demande est fermée.'], supplier_closed: [403, 'Les demandes de prix ne sont pas ouvertes pour le moment.'],
};

export function createSupplyInvitationsHandler({ db, resolveActor, sendInvitation }: SupplyInvitationsPorts) {
  return async (request: Request) => {
    try {
      if (!await resolveActor(request.headers.get('authorization'))) return fail(401, 'UNAUTHENTICATED', 'Session expirée. Reconnectez-vous.');
      if (request.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.');
      const body: any = await request.json().catch(() => null), email = body?.email ?? null;
      if (!body || typeof body !== 'object' || !Object.keys(body).every(key => ['requestId', 'email'].includes(key)) || !UUID.test(String(body.requestId)) || (email !== null && (typeof email !== 'string' || !email.trim() || email.length > 320)))
        return fail(400, 'BAD_REQUEST', 'Demande invalide.');
      const { data, error } = await db.rpc('supply_invite_v1', { p_request_id: body.requestId, p_email: email });
      if (error) {
        const known = hints[String(error.hint ?? '')];
        return known ? fail(known[0], String(error.hint).toUpperCase(), known[1]) : error.code === '42501' ? fail(403, 'FORBIDDEN', 'Cette action n’est pas autorisée.') : fail(503, 'UNAVAILABLE', 'L’invitation est momentanément indisponible. Réessayez dans un instant.');
      }
      if (data.state === 'link') return Response.json({ data: { state: 'link', token: data.token } }, { headers });
      if (data.state !== 'waiting') return Response.json({ data: { state: 'sent', sent: true } }, { headers });
      // Même réponse pour une adresse connue ou non : personne ne découvre qui a un compte. Un e-mail non parti est dit à l'acheteur, jamais présenté comme envoyé.
      const sent = await sendInvitation({ invitationId: data.invitationId, to: data.email, inviterName: data.inviterName ?? '', title: data.title }).then(() => true, () => false);
      return Response.json({ data: { state: 'sent', sent } }, { headers });
    } catch { return fail(503, 'UNAVAILABLE', 'L’invitation est momentanément indisponible. Réessayez dans un instant.'); }
  };
}

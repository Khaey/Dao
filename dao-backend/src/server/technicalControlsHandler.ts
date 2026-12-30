// #1014 — Contrôle des travaux par l'architecte ou le bureau d'études du Client. La base décide qui contrôle, corrige ou lève ;
// le serveur vérifie seulement le contenu réel des photos et envoie l'invitation par e-mail.
import type { MissionInvitationEmail } from '../services/ResendEmailTransport.js';
import { createPhotoCheck, type SitePhotosPorts } from './sitePhotosHandler.js';

export type TechnicalControlsPorts = Pick<SitePhotosPorts, 'db' | 'service' | 'resolveActor' | 'readUpload' | 'photoUrls'> & { sendInvitation: (input: MissionInvitationEmail) => Promise<void> };

export const missionLabels: Record<string, string> = {
  control: 'Contrôle des travaux', plans: 'Plans et études', quantities: 'Métrés et estimation', offers: 'Avis sur les offres reçues', planning: 'Planning et coordination', reception: 'Aide à la réception', permit: 'Dossier de permis de construire',
};
// Le droit de voir les prix accompagne l'avis : ce n'est pas une mission de plus dans l'e-mail.
const missionChoices = [...Object.keys(missionLabels), 'offer_prices'];
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9._:-]{8,90}$/;
const reserveActions = ['declare_correction', 'request_recheck', 'confirm_resolved'];
const fail = (status: number, code: string, error: string) => Response.json({ error, code }, { status, headers });
const id = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
const optionalId = (value: unknown) => value === null || value === undefined || id(value);
const only = (body: Record<string, unknown>, keys: string[]) => Object.keys(body).every(key => key === 'action' || keys.includes(key));

const hints: Record<string, [number, string]> = {
  mission_empty: [400, 'Cochez au moins une mission.'], mission_email: [400, 'Vérifiez l’adresse e-mail.'], mission_person: [409, 'Cet architecte n’est plus disponible.'],
  mission_paused: [409, 'Cet architecte n’accepte pas de nouvelle mission pour le moment.'],
  mission_self: [400, 'Vous ne pouvez pas vous inviter vous-même.'], mission_exists: [409, 'Il a déjà une mission ou une invitation sur ce chantier.'],
  mission_conflict: [409, 'Cette personne réalise ou gère déjà les travaux de ce chantier : elle ne peut pas les contrôler.'],
  mission_control_taken: [409, 'Quelqu’un contrôle déjà ce chantier. Arrêtez d’abord sa mission.'], mission_limit: [429, 'Vous avez envoyé beaucoup d’invitations aujourd’hui. Réessayez demain.'],
  control_closed: [409, 'Ce contrôle a déjà été envoyé. Actualisez la page.'],
};
function refused(error: any): Response {
  const known = hints[String(error?.hint ?? '')];
  if (known) return fail(known[0], String(error.hint).toUpperCase(), known[1]);
  if (error?.code === '42501') return fail(403, 'FORBIDDEN', 'Cette action n’est pas autorisée sur ce chantier.');
  if (error?.code === '40001' || error?.code === 'PT409') return fail(409, 'CHANGED', 'Cet élément vient d’évoluer. Actualisez la page.');
  if (['22023', '22P02', '23514'].includes(error?.code)) return fail(400, 'BAD_REQUEST', 'L’envoi n’a pas été accepté. Vérifiez puis réessayez.');
  return fail(503, 'UNAVAILABLE', 'Le contrôle des travaux est momentanément indisponible. Réessayez dans un instant.');
}

export function createTechnicalControlsHandler({ db, service, resolveActor, readUpload, photoUrls, sendInvitation }: TechnicalControlsPorts) {
  const checkPhoto = createPhotoCheck({ service, readUpload });
  return async (request: Request) => {
    try {
      const actor = await resolveActor(request.headers.get('authorization'));
      if (!actor) return fail(401, 'UNAUTHENTICATED', 'Session expirée. Reconnectez-vous.');
      if (request.method === 'GET') {
        const project = new URL(request.url).searchParams.get('project_id');
        if (!optionalId(project)) return fail(400, 'BAD_REQUEST', 'Paramètres invalides.');
        const { data, error } = await db.rpc('technical_controls_v1', { p_project_id: project });
        if (error) return refused(error);
        const photos = data.flatMap((lot: any) => [...lot.news.flatMap((entry: any) => entry.photos), ...lot.reserves.flatMap((reserve: any) => [...reserve.photos, ...reserve.correctionPhotos])])
          .filter((photo: any) => String(photo.mime).startsWith('image/'));
        const urls = photos.length ? await photoUrls([...new Set<string>(photos.map((photo: any) => photo.documentId))]) : {};
        for (const photo of photos) photo.url = urls[photo.documentId] ?? null;
        return Response.json({ data }, { headers });
      }
      if (request.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.');
      const text = await request.text();
      if (text.length > 100_000) return fail(413, 'PAYLOAD_TOO_LARGE', 'Envoi trop volumineux.');
      const bad = () => fail(400, 'BAD_REQUEST', 'Demande invalide.');
      let body: any;
      try { body = JSON.parse(text); } catch { return bad(); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return bad();
      const photosReady = async (documents: string[]) => (await Promise.all(documents.map(document => checkPhoto(document, actor.id)))).find(Boolean) ?? null;

      if (body.action === 'control') {
        const { awardItemId, inspectionId = null, title, points, key } = body;
        if (!only(body, ['awardItemId', 'inspectionId', 'title', 'points', 'key']) || !id(awardItemId) || !optionalId(inspectionId) || typeof title !== 'string' || !KEY.test(String(key))
          || !Array.isArray(points) || points.length < 1 || points.length > 30
          || !points.every((point: any) => point && typeof point === 'object' && typeof point.label === 'string' && typeof point.ok === 'boolean' && typeof (point.note ?? '') === 'string'
            && Array.isArray(point.documentIds) && point.documentIds.length <= 5 && point.documentIds.every(id))) return bad();
        const problem = await photosReady(points.flatMap((point: any) => point.documentIds));
        if (problem) return problem;
        const { data, error } = await db.rpc('submit_technical_control_v1', { p_input: { awardItemId, inspectionId, title,
          points: points.map((point: any) => ({ label: point.label, ok: point.ok, note: point.note ?? null, documentIds: point.documentIds })) }, p_idempotency_key: key });
        return error ? refused(error) : Response.json({ data }, { headers });
      }
      if (body.action === 'reserve') {
        const { reserveId, step, note = null, documentIds = [], revision, key } = body;
        if (!only(body, ['reserveId', 'step', 'note', 'documentIds', 'revision', 'key']) || !id(reserveId) || !reserveActions.includes(step) || (note !== null && (typeof note !== 'string' || note.length > 2000))
          || !Array.isArray(documentIds) || documentIds.length > 5 || !documentIds.every(id) || !Number.isInteger(revision) || revision < 1 || !KEY.test(String(key))) return bad();
        const problem = await photosReady(documentIds);
        if (problem) return problem;
        const { error } = await db.rpc('record_native_technical_reserve_event_v1', { p_reserve_id: reserveId, p_action: step, p_note: note, p_document_ids: documentIds, p_expected_revision: revision, p_idempotency_key: key });
        return error ? refused(error) : Response.json({ data: { done: true } }, { headers });
      }
      if (body.action === 'invite') {
        const { projectId, email = null, professionalId = null, missions, accordRequired = false } = body;
        if (!only(body, ['projectId', 'email', 'professionalId', 'missions', 'accordRequired']) || !id(projectId) || (email !== null && typeof email !== 'string') || !optionalId(professionalId)
          || !Array.isArray(missions) || !missions.every(mission => missionChoices.includes(mission)) || typeof accordRequired !== 'boolean') return bad();
        const { data, error } = await db.rpc('engineering_invite_v1', { p_project_id: projectId, p_email: email, p_professional_id: professionalId, p_missions: missions, p_accord_required: accordRequired });
        if (error) return refused(error);
        if (data.state !== 'waiting') return Response.json({ data: { state: 'proposed' } }, { headers });
        // L'invitation existe déjà : un e-mail non parti est dit au Client, jamais présenté comme envoyé.
        const sent = await sendInvitation({ invitationId: data.invitationId, to: data.email, inviterName: data.inviterName ?? '', title: data.title, missions: missions.flatMap(mission => missionLabels[mission] ?? []) }).then(() => true, () => false);
        return Response.json({ data: { state: 'waiting', sent } }, { headers });
      }
      return bad();
    } catch { return refused(null); }
  };
}

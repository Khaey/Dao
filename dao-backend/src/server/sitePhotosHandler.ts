// #926 — Carnet de chantier sur téléphone : photo directe, réponses du Client et de l'Artisan, alertes.
// Droits et états sont appliqués en base ; le serveur contrôle seulement le contenu réel de chaque photo avant de la partager.
import { createPushIdentity, knownPushEndpoint, sendPush, type PushIdentity, type PushSubscriptionRow } from '../services/webPush.js';
import { contractFileMatches } from './workContractsHandler.js';

type RpcDb = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: any; error: any }> };
export type SitePhotosPorts = {
  db: RpcDb; service: () => RpcDb; resolveActor: (authorization: string | null) => Promise<{ id: string } | null>;
  /** Lien d'envoi vers le stockage privé, rejouable après une coupure ; appelé seulement pour un chemin rendu par la base. */
  signUpload: (path: string) => Promise<string>;
  readUpload: (path: string) => Promise<Uint8Array | null>;
  /** Adresses temporaires des seules photos rendues par la base à cet appelant : une requête pour tout l'écran. */
  photoUrls: (documentIds: string[]) => Promise<Record<string, string>>;
  push?: typeof sendPush;
};

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9._:-]{8,100}$/;
const PUSH_SUBJECT = 'https://dao.tn';
const fail = (status: number, code: string, error: string, extra: object = {}) => Response.json({ error, code, ...extra }, { status, headers });
const id = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
const only = (body: Record<string, unknown>, keys: string[]) => Object.keys(body).every(key => key === 'action' || keys.includes(key));

function refused(error: any): Response {
  const hint = String(error?.hint ?? '');
  if (hint === 'photo_file') return fail(400, 'FILE', 'Photo refusée : JPG, PNG ou WebP, 10 Mo au maximum.');
  if (hint === 'photo_limit') return fail(429, 'LIMIT', 'Vous avez envoyé beaucoup de photos aujourd’hui. Réessayez demain.');
  if (hint === 'reply_exists') return fail(409, 'REPLY_EXISTS', 'Une réponse a déjà été envoyée.');
  if (error?.code === '42501') return fail(403, 'FORBIDDEN', 'Cette action est réservée au Client du chantier ou à l’Artisan titulaire du lot.');
  if (['22023', '22P02', '23514'].includes(error?.code)) return fail(400, 'BAD_REQUEST', 'L’envoi n’a pas été accepté. Vérifiez le texte puis réessayez.');
  return fail(503, 'UNAVAILABLE', 'Le carnet de chantier est momentanément indisponible. Réessayez dans un instant.');
}

export type PhoneAlert = { kind: string; projectId: string; eventId: string; note: string; projectTitle: string; contractorName: string; photos: number; text: string | null };
const cut = (text: string, size: number) => text.length > size ? `${text.slice(0, size - 1).trimEnd()}…` : text;
export function alertMessage(alert: PhoneAlert, language: 'fr' | 'ar') {
  const n = alert.photos, ar = language === 'ar';
  const count = ar ? (n === 1 ? 'تصويرة' : n === 2 ? 'زوز تصاور' : `${n} ${n <= 10 ? 'تصاور' : 'تصويرة'}`) : `${n} photo${n > 1 ? 's' : ''}`;
  const titles: Record<string, [string, string]> = {
    site_photo_question: ['Question du Client', 'سؤال من الكليون'], site_photo_reported: ['Le Client signale un point', 'الكليون نبّه على حاجة'], site_photo_reply: ['Réponse de l’Artisan', 'جواب من الصنايعي'],
  };
  const [title, body] = alert.kind === 'site_photo'
    ? [ar && alert.note === 'Photo du chantier' ? 'تصويرة من المرمّة' : alert.note, ar ? `${alert.contractorName} زاد ${count} في ${alert.projectTitle}.` : `${alert.contractorName} a ajouté ${count} à ${alert.projectTitle}.`]
    : [titles[alert.kind]?.[ar ? 1 : 0] ?? 'D.A.O.', alert.text ?? alert.note];
  // Une phrase arabe qui commence par un nom en lettres latines serait affichée de gauche à droite.
  const line = (text: string, size: number) => ar ? `\u200f${cut(text, size)}` : cut(text, size);
  return { title: line(title, 80), body: line(body, 180), url: `/app/carnet/${alert.projectId}?photo=${alert.eventId}`, tag: alert.eventId, lang: ar ? 'ar-TN' : 'fr', dir: ar ? 'rtl' : 'ltr' };
}

async function pushIdentity(service: RpcDb): Promise<PushIdentity> {
  const read = async (args: Record<string, string | null>) => { const { data, error } = await service.rpc('push_identity_v1', args); if (error) throw error; return data as PushIdentity | null; };
  const known = await read({ p_public_key: null, p_private_key: null });
  if (known) return known;
  const made = createPushIdentity();
  return (await read({ p_public_key: made.publicKey, p_private_key: made.privateKey }))!;
}

export function createSitePhotosHandler({ db, service, resolveActor, signUpload, readUpload, photoUrls, push = sendPush }: SitePhotosPorts) {
  /** Une alerte manquée ne fait jamais échouer l'envoi : la notification D.A.O. est déjà enregistrée. */
  async function alert(eventKey: string, actorId: string) {
    try {
      const admin = service();
      const { data, error } = await admin.rpc('push_alert_v1', { p_event_key: eventKey, p_actor: actorId });
      if (error || !data) return;
      const gone = await push(data.subscriptions as PushSubscriptionRow[], language => alertMessage(data, language), await pushIdentity(admin), PUSH_SUBJECT);
      if (gone.length) await admin.rpc('push_forget_v1', { p_ids: gone });
    } catch { /* l'alerte est facultative */ }
  }

  /** null si la photo est prête, sinon la réponse d'erreur. */
  async function checkPhoto(documentId: string, actorId: string): Promise<Response | null> {
    const check = (step: 'read' | 'approve') => service().rpc('site_photo_check_v1', { p_document_id: documentId, p_actor: actorId, p_step: step });
    const { data: file, error } = await check('read');
    if (error) return refused(error);
    if (file.status === 'approved') return null;
    if (file.status !== 'quarantined') return fail(400, 'FILE', 'Cette photo a été refusée. Reprenez-la.');
    const bytes = await readUpload(file.path);
    if (!bytes) return fail(409, 'PHOTO_MISSING', 'Une photo n’est pas arrivée entière. Elle va repartir.');
    if (!contractFileMatches(bytes, file.mime, Number(file.size))) return fail(400, 'FILE', 'Une photo est illisible. Reprenez-la.');
    const approved = await check('approve');
    return approved.error ? refused(approved.error) : null;
  }

  return async (request: Request) => {
    try {
      const actor = await resolveActor(request.headers.get('authorization'));
      if (!actor) return fail(401, 'UNAUTHENTICATED', 'Session expirée. Reconnectez-vous.');
      if (request.method === 'GET') {
        const query = new URL(request.url).searchParams;
        const project = query.get('project_id'), event = query.get('event_id'), before = query.get('before');
        const cursor = before === null ? null : /^(\d{4}-\d{2}-\d{2}T[\d:.]{8,15}(?:Z|\+00:00))~([0-9a-f-]{36})$/i.exec(before);
        if (!id(project) || (event !== null && !id(event)) || (before !== null && (!cursor || !id(cursor[2])))) return fail(400, 'BAD_REQUEST', 'Paramètres invalides.');
        const { data, error } = await db.rpc('site_photo_journal_v1', { p_project_id: project, p_event_id: event, p_before_created_at: cursor?.[1] ?? null, p_before_id: cursor?.[2] ?? null, p_limit: 20 });
        if (error) return refused(error);
        const last = data.entries.length === 20 ? data.entries.at(-1) : null;
        const photos = data.entries.flatMap((entry: any) => entry.photos).filter((photo: any) => String(photo.mime).startsWith('image/'));
        const urls = photos.length ? await photoUrls(photos.map((photo: any) => photo.documentId)) : {};
        for (const photo of photos) photo.url = urls[photo.documentId] ?? null;
        return Response.json({ data: { ...data, next: last ? `${last.createdAt}~${last.id}` : null } }, { headers });
      }
      if (request.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.');
      const text = await request.text();
      if (text.length > 16_000) return fail(413, 'PAYLOAD_TOO_LARGE', 'Envoi trop volumineux.');
      let body: any;
      try { body = JSON.parse(text); } catch { return fail(400, 'BAD_REQUEST', 'Demande invalide.'); }
      const bad = () => fail(400, 'BAD_REQUEST', 'Demande invalide.');
      if (!body || typeof body !== 'object' || Array.isArray(body)) return bad();
      if (body.action === 'upload') {
        if (!only(body, ['awardItemId', 'mime', 'size', 'key']) || !id(body.awardItemId) || typeof body.mime !== 'string' || !Number.isSafeInteger(body.size) || !KEY.test(String(body.key))) return bad();
        const { data, error } = await db.rpc('site_photo_upload_v1', { p_award_item_id: body.awardItemId, p_mime_type: body.mime, p_size_bytes: body.size, p_upload_key: body.key });
        if (error) return refused(error);
        // Déjà contrôlée lors d'un envoi précédent : rien à renvoyer.
        return Response.json({ data: { documentId: data.documentId, path: data.path, token: data.status === 'quarantined' ? await signUpload(data.path) : null } }, { headers });
      }
      if (body.action === 'send') {
        const { awardItemId, note, place = null, percent = null, documentIds, key } = body;
        if (!only(body, ['awardItemId', 'note', 'place', 'percent', 'documentIds', 'key']) || !id(awardItemId) || typeof note !== 'string' || (place !== null && typeof place !== 'string')
          || (percent !== null && !Number.isInteger(percent)) || !Array.isArray(documentIds) || documentIds.length < 1 || documentIds.length > 10 || !documentIds.every(id) || !KEY.test(String(key))) return bad();
        const problem = (await Promise.all(documentIds.map(document => checkPhoto(document, actor.id)))).find(Boolean);
        if (problem) return problem;
        const { data, error } = await db.rpc('site_photo_entry_v1', { p_award_item_id: awardItemId, p_note: note, p_place: place, p_percent: percent, p_document_ids: documentIds, p_idempotency_key: key });
        if (error) return refused(error);
        void alert(`site_photo:${data.id}`, actor.id);
        return Response.json({ data }, { headers });
      }
      if (body.action === 'answer') {
        const { eventId, outcome, reason = null, key } = body;
        if (!only(body, ['eventId', 'outcome', 'reason', 'key']) || !id(eventId) || !['acknowledged', 'question', 'disputed'].includes(outcome) || (reason !== null && typeof reason !== 'string') || !KEY.test(String(key))) return bad();
        const { data, error } = await db.rpc('record_site_observation', { p_event_id: eventId, p_outcome: outcome, p_reason: reason, p_idempotency_key: key });
        if (error) return refused(error);
        if (outcome !== 'acknowledged') void alert(`site_observation:${data.id}`, actor.id);
        return Response.json({ data: { id: data.id } }, { headers });
      }
      if (body.action === 'reply') {
        if (!only(body, ['observationId', 'body']) || !id(body.observationId) || typeof body.body !== 'string') return bad();
        const { data, error } = await db.rpc('site_observation_reply_v1', { p_observation_id: body.observationId, p_body: body.body });
        if (error) return refused(error);
        void alert(`site_reply:${body.observationId}`, actor.id);
        return Response.json({ data }, { headers });
      }
      return bad();
    } catch { return refused(null); }
  };
}

/** Abonnement d'un téléphone aux alertes : la clé publique du serveur, puis l'adresse donnée par le navigateur. */
export function createPhoneAlertsHandler({ db, service, resolveActor }: Pick<SitePhotosPorts, 'db' | 'service' | 'resolveActor'>) {
  return async (request: Request) => {
    try {
      if (!await resolveActor(request.headers.get('authorization'))) return fail(401, 'UNAUTHENTICATED', 'Session expirée. Reconnectez-vous.');
      if (request.method === 'GET') return Response.json({ data: { publicKey: (await pushIdentity(service())).publicKey } }, { headers });
      const body: any = await request.json().catch(() => null);
      if (!knownPushEndpoint(body?.endpoint)) return fail(400, 'BAD_REQUEST', 'Ce navigateur ne permet pas les alertes D.A.O.');
      const { error } = request.method === 'DELETE' ? await db.rpc('push_unsubscribe_v1', { p_endpoint: body.endpoint })
        : await db.rpc('push_subscribe_v1', { p_endpoint: body.endpoint, p_p256dh: String(body.p256dh ?? ''), p_auth: String(body.auth ?? ''), p_language: body.language === 'ar' ? 'ar' : 'fr' });
      return error ? refused(error) : Response.json({ data: { done: true } }, { headers });
    } catch { return refused(null); }
  };
}

// #936 — Choix des matériaux : l'Artisan titulaire montre des options, le Client choisit.
// Droits et états sont appliqués en base ; le serveur contrôle seulement le contenu réel de chaque photo avant de la montrer.
import { contractFileMatches } from './workContractsHandler.js';

type RpcDb = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: any; error: any }> };
export type MaterialChoicesPorts = {
  db: RpcDb; service: () => RpcDb; resolveActor: (authorization: string | null) => Promise<{ id: string } | null>;
  /** Lien d'envoi vers le stockage privé ; appelé seulement pour un chemin rendu par la base. */
  signUpload: (path: string) => Promise<string>;
  readUpload: (path: string) => Promise<Uint8Array | null>;
  /** Adresses temporaires des seules photos rendues par la base à cet appelant. */
  photoUrls: (documentIds: string[]) => Promise<Record<string, string>>;
};

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9._:-]{8,100}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const AMOUNT = /^-?\d{1,13}$/;
const FIELDS: Record<string, string[]> = {
  propose: ['awardItemId', 'title', 'deadline', 'options'], repropose: ['choiceId', 'title', 'deadline', 'options'],
  choose: ['choiceId', 'optionId'], more: ['choiceId', 'request'], reopen: ['choiceId'], order: ['choiceId'], undo_order: ['choiceId'], withdraw: ['choiceId'],
};
const fail = (status: number, code: string, error: string) => Response.json({ error, code }, { status, headers });
const id = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const words = (value: unknown, min: number, max: number) => typeof value === 'string' && value.trim().length >= min && value.trim().length <= max;

export function materialChoiceError(error: any): { status: number; code: string; message: string } {
  const hint = String(error?.hint ?? '');
  if (hint === 'photo_file') return { status: 400, code: 'FILE', message: 'Photo refusée : JPG, PNG ou WebP, 10 Mo au maximum.' };
  if (hint === 'photo_limit') return { status: 429, code: 'LIMIT', message: 'Vous avez envoyé beaucoup de photos aujourd’hui. Réessayez demain.' };
  if (hint === 'material_state') return { status: 409, code: 'CHANGED', message: 'Ce choix vient de changer. Voici sa dernière version.' };
  if (hint === 'material_disabled') return { status: 403, code: 'DISABLED', message: 'Le choix des matériaux est désactivé sur ce chantier.' };
  if (hint === 'material_deadline') return { status: 400, code: 'DEADLINE', message: 'La date limite est déjà passée.' };
  if (error?.code === '42501') return { status: 403, code: 'FORBIDDEN', message: 'Cette action est réservée au Client du chantier ou à l’Artisan titulaire du lot.' };
  if (error?.code === 'P0002') return { status: 404, code: 'NOT_FOUND', message: 'Ce choix n’existe plus.' };
  if (['22023', '22P02', '23514'].includes(error?.code)) return { status: 400, code: 'BAD_REQUEST', message: 'L’envoi n’a pas été accepté. Vérifiez le texte et les options, puis réessayez.' };
  return { status: 503, code: 'UNAVAILABLE', message: 'Le choix des matériaux est momentanément indisponible. Réessayez dans un instant.' };
}

/** Valide la forme d'une commande ; tout champ inconnu est refusé. */
export function normalizeMaterialCommand(body: unknown): { action: string; key: string; input: Record<string, unknown> } | null {
  if (!isObject(body)) return null;
  const { action, idempotencyKey, ...input } = body;
  if (typeof action !== 'string' || !Object.hasOwn(FIELDS, action) || typeof idempotencyKey !== 'string' || !KEY.test(idempotencyKey)
    || Object.keys(input).some(key => !FIELDS[action].includes(key))) return null;
  if (!id(input[action === 'propose' ? 'awardItemId' : 'choiceId'])) return null;
  if (action === 'choose' && !id(input.optionId)) return null;
  if (action === 'more' && !words(input.request, 3, 500)) return null;
  if (action === 'propose' || action === 'repropose') {
    if (!words(input.title, 3, 120) || (input.deadline != null && !(typeof input.deadline === 'string' && DATE.test(input.deadline)))) return null;
    if (!Array.isArray(input.options) || input.options.length < 2 || input.options.length > 6) return null;
    const valid = input.options.every(option => isObject(option) && Object.keys(option).every(key => ['name', 'supplementMillimes', 'documentId', 'advised'].includes(key))
      && words(option.name, 1, 80) && (option.supplementMillimes == null || (typeof option.supplementMillimes === 'string' && AMOUNT.test(option.supplementMillimes)))
      && (option.documentId == null || id(option.documentId)) && (option.advised == null || typeof option.advised === 'boolean'));
    if (!valid) return null;
  }
  return { action, key: idempotencyKey, input };
}

export function createMaterialChoicesHandler({ db, service, resolveActor, signUpload, readUpload, photoUrls }: MaterialChoicesPorts) {
  const refused = (error: any) => { const mapped = materialChoiceError(error); return fail(mapped.status, mapped.code, mapped.message); };

  async function answer(data: any) {
    const options = data.choices.flatMap((choice: any) => choice.options).filter((option: any) => option.documentId);
    // Une photo indisponible n'empêche jamais de choisir.
    const urls = options.length ? await photoUrls(options.map((option: any) => option.documentId)).catch(() => ({} as Record<string, string>)) : {};
    for (const option of options) option.photoUrl = urls[option.documentId] ?? null;
    return Response.json({ data }, { headers });
  }

  /** null si la photo est prête, sinon la réponse d'erreur. */
  async function checkPhoto(documentId: string, actorId: string): Promise<Response | null> {
    const check = (step: 'read' | 'approve') => service().rpc('material_photo_check_v1', { p_document_id: documentId, p_actor: actorId, p_step: step });
    const { data: file, error } = await check('read');
    if (error) return refused(error);
    if (file.status === 'approved') return null;
    const bytes = file.status === 'quarantined' ? await readUpload(file.path) : null;
    if (!bytes || !contractFileMatches(bytes, file.mime, Number(file.size))) return fail(400, 'FILE', 'Une photo est illisible ou incomplète. Reprenez-la.');
    const approved = await check('approve');
    return approved.error ? refused(approved.error) : null;
  }

  return async (request: Request) => {
    try {
      const actor = await resolveActor(request.headers.get('authorization'));
      if (!actor) return fail(401, 'UNAUTHENTICATED', 'Session expirée. Reconnectez-vous.');
      if (request.method === 'GET') {
        const query = new URL(request.url).searchParams, project = query.get('project_id');
        if ([...query.keys()].join() !== 'project_id' || !id(project)) return fail(400, 'BAD_REQUEST', 'Paramètres invalides.');
        const { data, error } = await db.rpc('material_choices_v1', { p_project_id: project });
        return error ? refused(error) : await answer(data);
      }
      if (request.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.');
      const text = await request.text();
      if (text.length > 16_000) return fail(413, 'PAYLOAD_TOO_LARGE', 'Envoi trop volumineux.');
      let body: any;
      try { body = JSON.parse(text); } catch { return fail(400, 'BAD_REQUEST', 'Demande invalide.'); }
      if (isObject(body) && body.action === 'upload') {
        const { awardItemId, mime, size, idempotencyKey } = body;
        if (Object.keys(body).some(key => !['action', 'awardItemId', 'mime', 'size', 'idempotencyKey'].includes(key)) || !id(awardItemId)
          || typeof mime !== 'string' || !Number.isSafeInteger(size) || !KEY.test(String(idempotencyKey))) return fail(400, 'BAD_REQUEST', 'Demande invalide.');
        const { data, error } = await db.rpc('material_photo_upload_v1', { p_award_item_id: awardItemId, p_mime_type: mime, p_size_bytes: size, p_upload_key: idempotencyKey });
        if (error) return refused(error);
        return Response.json({ data: { documentId: data.documentId, path: data.path, token: data.status === 'quarantined' ? await signUpload(data.path) : null } }, { headers });
      }
      const command = normalizeMaterialCommand(body);
      if (!command) return fail(400, 'BAD_REQUEST', 'Vérifiez le texte et les options, puis réessayez.');
      if (Array.isArray(command.input.options)) {
        const photos = [...new Set(command.input.options.map((option: any) => option.documentId).filter(Boolean))] as string[];
        const problem = (await Promise.all(photos.map(photo => checkPhoto(photo, actor.id)))).find(Boolean);
        if (problem) return problem;
      }
      const { data, error } = await db.rpc('material_choice_command_v1', { p_action: command.action, p_input: command.input, p_idempotency_key: command.key });
      return error ? refused(error) : await answer(data);
    } catch { return refused(null); }
  };
}

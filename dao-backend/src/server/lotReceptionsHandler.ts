// #911 — API de la réception d'un lot et de la clôture du chantier : choix du Client, procès-verbal, PDF, exemplaire signé.
// Droits, états et immuabilité sont appliqués en base. Aucun paiement, dette ou effet juridique automatique.
import { pdfPrintable } from '../services/QuotePdfService.js';
import { receptionPdf } from '../services/ReceptionPdf.js';
import { contractFileMatches } from './workContractsHandler.js';

type RpcDb = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: any; error: any }> };
export type LotReceptionsPorts = {
  db: RpcDb; service: () => RpcDb; resolveActor: (authorization: string | null) => Promise<{ id: string } | null>;
  signUpload: (path: string) => Promise<string>; readUpload: (path: string) => Promise<Uint8Array | null>;
};

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9._:-]{8,100}$/;
const UNAVAILABLE = 'Réception temporairement indisponible.';
const FIELDS = {
  set_rule: ['projectId', 'rule'], prepare: ['awardItemId', 'receivedOn', 'warranties', 'notes'], confirm: ['receptionId'], dispute: ['receptionId', 'reason'],
  withdraw: ['receptionId', 'reason'], attach: ['receptionId', 'documentId'], close: ['projectId', 'reason'], reopen: ['projectId', 'reason'],
} as const;
type Action = keyof typeof FIELDS;
const REASON_REQUIRED: readonly Action[] = ['dispute', 'reopen'];

const HINTS: Record<string, [number, string, string]> = {
  reception_other_party: [403, 'OTHER_PARTY', 'La réponse revient à l’autre partie.'],
  reception_award_closed: [409, 'AWARD_CLOSED', 'Ce lot n’est plus actif : sa réception est en lecture seule.'],
  reception_state: [409, 'STATE', 'Ce procès-verbal a changé d’état. La page a été rechargée.'],
  reception_not_requested: [409, 'NOT_REQUESTED', 'Le Client n’a pas demandé de procès-verbal sur ce chantier.'],
  reception_reserves_changed: [409, 'RESERVES_CHANGED', 'Une réserve a été ajoutée depuis la préparation. Contestez ce procès-verbal : une nouvelle version la reprendra.'],
  reception_date: [400, 'DATE', 'Indiquez une date de réception valide, au plus tard aujourd’hui.'],
  reception_file: [400, 'FILE', 'Fichier refusé : PDF, JPG, PNG ou WebP, 20 Mo au maximum.'],
  closure_state: [409, 'STATE', 'La clôture du chantier a changé d’état. La page a été rechargée.'],
  closure_reception: [409, 'RECEPTION_REQUIRED', 'Il manque un procès-verbal que vous avez rendu obligatoire. Terminez-le ou décochez la case.'],
  closure_remaining: [409, 'REMAINING', 'Il reste des points ouverts. Expliquez pourquoi vous clôturez quand même.'],
};
export function lotReceptionError(error: any): { status: number; code: string; message: string } {
  const known = HINTS[String(error?.hint ?? '')];
  if (known) return { status: known[0], code: known[1], message: known[2] };
  if (error?.code === '42501') return { status: 403, code: 'FORBIDDEN', message: 'Cette action est réservée au Client ou à l’Artisan titulaire du lot.' };
  if (error?.code === 'P0002') return { status: 404, code: 'NOT_FOUND', message: 'Réception introuvable.' };
  if (error?.code === '23505') return { status: 409, code: 'STATE', message: 'Ce procès-verbal a changé d’état. La page a été rechargée.' };
  if (['22023', '22P02', '23503', '23514'].includes(error?.code)) return { status: 400, code: 'BAD_REQUEST', message: 'Demande refusée : vérifiez la date, les garanties, le motif ou le document.' };
  return { status: 503, code: 'UNAVAILABLE', message: UNAVAILABLE };
}

/** Champs connus seulement ; les limites exactes sont revérifiées en base. */
export function normalizeLotReceptionCommand(body: unknown): { action: Action; input: Record<string, unknown>; key: string } | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const { action, idempotencyKey, ...input } = body as Record<string, unknown>;
  if (typeof action !== 'string' || !Object.hasOwn(FIELDS, action) || typeof idempotencyKey !== 'string' || !KEY.test(idempotencyKey)) return null;
  const fields: readonly string[] = FIELDS[action as Action];
  if (Object.keys(input).some(key => !fields.includes(key))) return null;
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    const value = input[field];
    if (field.endsWith('Id')) { if (typeof value !== 'string' || !UUID.test(value)) return null; out[field] = value.toLowerCase(); continue; }
    if (field === 'rule') { if (!['none', 'agreement', 'signed'].includes(value as string)) return null; out[field] = value; continue; }
    if (field === 'receivedOn') { if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null; out[field] = value; continue; }
    if (field === 'warranties') {
      if (value == null) continue;
      if (!Array.isArray(value) || value.length > 5) return null;
      const list = value.map((w: any) => w && typeof w.label === 'string' && Number.isInteger(w.months) && w.months >= 1 && w.months <= 240 && w.label.trim().length >= 3 && w.label.trim().length <= 120
        ? { label: w.label.trim(), months: w.months } : null);
      if (list.includes(null)) return null;
      if (list.length) out[field] = list;
      continue;
    }
    if (value == null || value === '') { if (field === 'reason' && REASON_REQUIRED.includes(action as Action)) return null; continue; }
    if (typeof value !== 'string') return null;
    const text = value.trim();
    if (field === 'reason' ? text.length < 5 || text.length > 2000 : text.length > 4000) return null;
    if (text) out[field] = text;
  }
  return { action: action as Action, input: out, key: idempotencyKey };
}

export function createLotReceptionsHandler({ db, service, resolveActor, signUpload, readUpload }: LotReceptionsPorts) {
  const fail = (status: number, code: string, error: string) => Response.json({ error, code }, { status, headers });
  const refused = (error: any) => { const m = lotReceptionError(error); return fail(m.status, m.code, m.message); };

  async function read(request: Request) {
    const query = new URL(request.url).searchParams;
    const projectId = query.get('project_id'); const receptionId = query.get('reception_id');
    if ([...query.keys()].some(key => !['project_id', 'reception_id'].includes(key)) || !projectId || !UUID.test(projectId) || (receptionId !== null && !UUID.test(receptionId)))
      return fail(400, 'BAD_REQUEST', 'Paramètres invalides.');
    const { data, error } = await db.rpc('lot_receptions_v1', { p_project_id: projectId.toLowerCase() });
    if (error) return refused(error);
    if (receptionId === null) return Response.json({ data }, { headers });
    const reception = data.lots.find((lot: any) => lot.reception?.id === receptionId.toLowerCase())?.reception;
    if (!reception) return fail(404, 'NOT_FOUND', 'Ce procès-verbal n’est plus en cours.');
    const pdf = receptionPdf(reception);
    return new Response(pdf.bytes as BodyInit, { headers: { ...headers, 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${pdf.filename}"`, 'X-Content-Type-Options': 'nosniff' } });
  }

  /** L'exemplaire signé reste en quarantaine tant que le serveur n'a pas vérifié sa taille et son vrai type. */
  async function checkFile(input: Record<string, unknown>, actorId: string) {
    const check = (step: 'read' | 'approve') => service().rpc('lot_reception_document_check_v1', { p_reception_id: input.receptionId, p_document_id: input.documentId, p_actor: actorId, p_step: step });
    const { data: file, error } = await check('read');
    if (error) return refused(error);
    if (file.status !== 'quarantined') return null;
    const bytes = await readUpload(file.path);
    if (!bytes || !contractFileMatches(bytes, file.mime, Number(file.size))) return fail(400, 'FILE', 'Ce fichier est illisible ou incomplet. Déposez de nouveau l’exemplaire signé en PDF, JPG, PNG ou WebP.');
    const approved = await check('approve');
    return approved.error ? refused(approved.error) : null;
  }

  return async (request: Request) => {
    try {
      const actor = await resolveActor(request.headers.get('authorization'));
      if (!actor) return fail(401, 'UNAUTHENTICATED', 'Authentification requise.');
      if (request.method === 'GET') return await read(request);
      if (request.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.');
      const raw = await request.text();
      if (raw.length > 32_000) return fail(413, 'PAYLOAD_TOO_LARGE', 'Commande trop volumineuse.');
      let body: any;
      try { body = JSON.parse(raw); } catch { return fail(400, 'BAD_REQUEST', 'Corps JSON invalide.'); }
      if (body?.action === 'upload') {
        const { receptionId, name, mime, size } = body;
        if (Object.keys(body).length !== 5 || typeof receptionId !== 'string' || !UUID.test(receptionId) || typeof name !== 'string' || typeof mime !== 'string' || !Number.isSafeInteger(size))
          return fail(400, 'BAD_REQUEST', 'Fichier refusé.');
        const { data, error } = await db.rpc('lot_reception_document_v1', { p_reception_id: receptionId.toLowerCase(), p_original_name: name, p_mime_type: mime, p_size_bytes: size });
        if (error) return refused(error);
        return Response.json({ data: { ...data, token: await signUpload(data.path) } }, { headers });
      }
      const command = normalizeLotReceptionCommand(body);
      if (!command) return fail(400, 'BAD_REQUEST', 'Demande invalide : vérifiez la date, les garanties, le motif ou le document.');
      const written = [command.input.notes, ...((command.input.warranties as Array<{ label: string }> | undefined) ?? []).map(w => w.label)].filter(Boolean) as string[];
      if (command.action === 'prepare' && written.some(value => !pdfPrintable(value.replace(/[\r\n\t]/g, ' '))))
        return fail(400, 'LATIN_ONLY', 'Le PDF ne sait pas encore écrire l’arabe ni les symboles spéciaux. Écrivez en lettres latines, ou ajoutez ce texte à la main sur le papier.');
      if (command.action === 'attach') { const problem = await checkFile(command.input, actor.id); if (problem) return problem; }
      const { data, error } = await db.rpc('lot_reception_command_v1', { p_action: command.action, p_input: command.input, p_idempotency_key: command.key });
      return error ? refused(error) : Response.json({ data }, { headers });
    } catch {
      return fail(503, 'UNAVAILABLE', UNAVAILABLE);
    }
  };
}

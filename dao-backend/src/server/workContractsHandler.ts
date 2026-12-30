// #900 — API du contrat Client–Artisan facultatif : préparation, PDF, dépôt du document signé, confirmation, essai en ligne.
// Droits, états et immuabilité sont appliqués en base. Un essai de signature en ligne n'est jamais un contrat signé.
import { createHash } from 'node:crypto';
import { DropboxSignRefusal, type DropboxSignTestTransport } from '../integrations/providers/dropboxSignTestTransport.js';
import { pdfPrintable } from '../services/QuotePdfService.js';
import { workContractPdf, type WorkContractDocument } from '../services/WorkContractPdf.js';

type RpcDb = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: any; error: any }> };
export type WorkContractsPorts = {
  db: RpcDb; service: () => RpcDb; resolveActor: (authorization: string | null) => Promise<{ id: string } | null>;
  /** Lien d'envoi vers le stockage privé ; appelé seulement pour un chemin rendu par la base. */
  signUpload: (path: string) => Promise<string>;
  /** Contenu du fichier déposé ; `null` s'il n'est pas arrivé. Appelé seulement pour un chemin rendu par la base. */
  readUpload: (path: string) => Promise<Uint8Array | null>;
  transport: (apiKey: string) => Pick<DropboxSignTestTransport, 'sendTestRequest' | 'readTestStatus' | 'cancelTestRequest'>;
};

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9._:-]{8,100}$/;
const UNAVAILABLE = 'Contrats temporairement indisponibles.';
const FIELDS = {
  prepare: ['awardId', 'clauses', 'parties'], amend: ['awardId', 'changes', 'extraDays'], deposit: ['contractId', 'documentId'], confirm: ['contractId'], dispute: ['contractId', 'reason'],
  withdraw: ['contractId', 'reason'], esign_send: ['contractId'], esign_refresh: ['contractId'], esign_cancel: ['contractId'],
  dao_sign: ['contractId', 'documentId'], dao_return: ['contractId', 'reason'],
} as const;
export type WorkContractAction = keyof typeof FIELDS;

export function workContractError(error: any): { status: number; code: string; message: string } {
  const hint = String(error?.hint ?? '');
  if (hint === 'contract_other_party') return { status: 403, code: 'OTHER_PARTY', message: 'La confirmation revient à l’autre partie.' };
  if (hint === 'contract_document_pending') return { status: 409, code: 'DOCUMENT_PENDING', message: 'Le document est encore en cours de contrôle. Réessayez dans un instant.' };
  if (hint === 'contract_award_closed') return { status: 409, code: 'AWARD_CLOSED', message: 'Cette attribution n’est plus active : son contrat est en lecture seule.' };
  if (hint === 'contract_esign_unavailable') return { status: 409, code: 'ESIGN_UNAVAILABLE', message: 'La signature en ligne n’est pas ouverte. La signature sur papier reste possible.' };
  if (hint === 'contract_esign_limit') return { status: 429, code: 'ESIGN_LIMIT', message: 'Trois essais ont déjà été envoyés aujourd’hui pour ce contrat. Réessayez demain ou signez sur papier.' };
  if (hint === 'contract_no_signer') return { status: 409, code: 'NO_SIGNER', message: 'D.A.O. n’a pas encore de signataire pour ce contrat. Préparez un contrat à deux, ou réessayez plus tard.' };
  if (hint === 'contract_signer_only') return { status: 403, code: 'SIGNER_ONLY', message: 'Seul le compte signataire de D.A.O. peut vérifier et signer ce contrat.' };
  if (hint === 'contract_signer_changed') return { status: 409, code: 'SIGNER_CHANGED', message: 'Ce contrat nomme un autre signataire de D.A.O. Demandez une correction : le Client ou l’Artisan le prépare de nouveau à votre nom.' };
  if (hint === 'contract_commission_due') return { status: 409, code: 'COMMISSION_DUE', message: 'La commission de ce chantier n’est pas encore reçue. Confirmez le virement du Client, puis signez le contrat.' };
  if (hint === 'contract_not_signed') return { status: 409, code: 'NOT_SIGNED', message: 'Un avenant se prépare après la signature du contrat. Tant qu’il n’est pas signé, modifiez le contrat.' };
  if (hint === 'amendment_no_signer') return { status: 409, code: 'NO_SIGNER', message: 'D.A.O. n’a pas de signataire en ce moment. Réessayez plus tard : l’avenant porte les mêmes trois signatures que le contrat.' };
  if (hint === 'contract_closed') return { status: 409, code: 'CLOSED', message: 'Ce contrat a changé d’état. La page a été rechargée.' };
  if (error?.code === '42501') return { status: 403, code: 'FORBIDDEN', message: 'Ce contrat est réservé au Client et à l’Artisan titulaire.' };
  if (error?.code === 'P0002') return { status: 404, code: 'NOT_FOUND', message: 'Contrat introuvable.' };
  if (error?.code === '23505') return { status: 409, code: 'CLOSED', message: 'Ce contrat a changé d’état. La page a été rechargée.' };
  if (['22023', '22P02', '23503', '23514'].includes(error?.code)) return { status: 400, code: 'BAD_REQUEST', message: 'Demande refusée : vérifiez le texte, le motif ou le document.' };
  return { status: 503, code: 'UNAVAILABLE', message: UNAVAILABLE };
}

/** Champs connus seulement ; motif de 5 à 2000 caractères ; clauses de 4000 caractères au maximum. */
export function normalizeWorkContractCommand(body: unknown): { action: WorkContractAction; input: Record<string, string>; key: string } | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const { action, idempotencyKey, ...input } = body as Record<string, unknown>;
  if (typeof action !== 'string' || !Object.hasOwn(FIELDS, action) || typeof idempotencyKey !== 'string' || !KEY.test(idempotencyKey)) return null;
  const fields: readonly string[] = FIELDS[action as WorkContractAction];
  if (Object.keys(input).some(key => !fields.includes(key))) return null;
  const out: Record<string, string> = {};
  for (const field of fields) {
    const value = input[field];
    if (field.endsWith('Id')) { if (typeof value !== 'string' || !UUID.test(value)) return null; out[field] = value.toLowerCase(); continue; }
    if (value == null || value === '') { if (action === 'dispute' || action === 'dao_return' || field === 'changes') return null; continue; }
    if (field === 'extraDays') { if (!Number.isInteger(value) || Number(value) < 1 || Number(value) > 999) return null; out[field] = String(value); continue; }
    if (typeof value !== 'string') return null;
    const text = value.trim();
    if (field === 'parties' && text !== 'three') return null;
    if (field === 'reason' ? text.length < 5 || text.length > 2000 : field === 'changes' ? text.length < 5 || text.length > 4000 : text.length > 4000) return null;
    if (text) out[field] = text;
  }
  return { action: action as WorkContractAction, input: out, key: idempotencyKey };
}

/** Taille annoncée et signature réelle du fichier : un fichier renommé ou tronqué est refusé. */
export function contractFileMatches(bytes: Uint8Array, mime: string, size: number) {
  const text = (start: number, end: number) => Buffer.from(bytes.subarray(start, end)).toString('latin1');
  if (bytes.byteLength !== size) return false;
  if (mime === 'application/pdf') return text(0, 5) === '%PDF-';
  if (mime === 'image/jpeg') return text(0, 3) === '\xff\xd8\xff';
  if (mime === 'image/png') return text(0, 8) === '\x89PNG\r\n\x1a\n';
  return mime === 'image/webp' && text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP';
}

export function createWorkContractsHandler({ db, service, resolveActor, signUpload, readUpload, transport }: WorkContractsPorts) {
  const fail = (status: number, code: string, error: string) => Response.json({ error, code }, { status, headers });
  const refused = (error: any) => { const m = workContractError(error); return fail(m.status, m.code, m.message); };
  const snapshot = async (awardId: string | null, extra: Record<string, unknown> = {}) => {
    const { data, error } = await db.rpc('work_contracts_v1', { p_award_id: awardId });
    if (error) return refused(error);
    return Response.json({ data: Array.isArray(data) ? data : { ...data, ...extra } }, { headers });
  };

  async function electronic(action: WorkContractAction, contractId: string, awardId: string, actorId: string) {
    const admin = service();
    const context = (step: 'start' | 'read') => admin.rpc('work_contract_esign_context_v1', { p_contract_id: contractId, p_actor: actorId, p_step: step });
    const record = (event: string, ref: string | null = null) => admin.rpc('work_contract_esign_record_v1', { p_contract_id: contractId, p_actor: actorId, p_event: event, p_provider_ref: ref });
    const { data, error } = await context(action === 'esign_send' ? 'start' : 'read');
    if (error) return refused(error);
    const provider = transport(data.apiKey);
    if (action === 'esign_refresh') {
      let status;
      try { status = await provider.readTestStatus(data.providerRef); }
      catch { return fail(502, 'PROVIDER', 'Le service de signature ne répond pas. Réessayez dans un instant.'); }
      if (status.isComplete) { const done = await record('esign_completed'); if (done.error) return refused(done.error); }
      return snapshot(awardId, { esignSigned: status.signedCount });
    }
    const pdf = workContractPdf(data as WorkContractDocument);
    let ref: string;
    try {
      ref = (await provider.sendTestRequest({
        operationId: contractId, contractId, versionId: contractId, currentVersionId: contractId, environment: 'sandbox', legalEffectEnabled: false,
        expectedPdfSha256: createHash('sha256').update(pdf.bytes).digest('hex'), pdfBytes: pdf.bytes,
        signers: [{ role: 'contractor', ...data.contractor }, { role: 'client', ...data.client }],
      })).signatureRequestId;
    } catch (cause) {
      await record('esign_cancelled');
      if ((cause as Error)?.message === 'DROPBOX_TEST_SIGNERS_INVALID')
        return fail(409, 'SIGNERS', 'Le nom ou l’adresse e-mail d’une des parties ne permet pas la signature en ligne. Signez sur papier.');
      // Compte gratuit : Dropbox Sign n'envoie qu'à l'adresse de son titulaire (403), ou demande une offre payante (402).
      if (cause instanceof DropboxSignRefusal && [402, 403].includes(cause.status)) return fail(409, 'ESIGN_PLAN', 'L’abonnement actuel de D.A.O. ne permet pas encore la signature en ligne. Rien n’a changé ; vous pouvez signer sur papier.');
      if (cause instanceof DropboxSignRefusal)
        return fail(502, 'PROVIDER', `Dropbox Sign a refusé l’essai (${[cause.status, cause.detail].filter(Boolean).join(' · ')}). Rien n’a changé ; la signature sur papier reste possible.`);
      if ((cause as Error)?.message === 'DROPBOX_TEST_RESPONSE_UNEXPECTED')
        return fail(502, 'PROVIDER', 'Dropbox Sign a répondu de façon inattendue. Un e-mail d’essai a pu partir : ignorez-le, il n’a aucune valeur.');
      return fail(502, 'PROVIDER', 'L’essai n’a pas pu être envoyé. Rien n’a changé ; la signature sur papier reste possible.');
    }
    const sent = await record('esign_sent', ref);
    if (sent.error) return refused(sent.error);
    return snapshot(awardId);
  }

  return async (request: Request) => {
    try {
      const actor = await resolveActor(request.headers.get('authorization'));
      if (!actor) return fail(401, 'UNAUTHENTICATED', 'Authentification requise.');
      if (request.method === 'GET') {
        const query = new URL(request.url).searchParams;
        // Équipe D.A.O. : contrats à trois parties ; la base décide de ce que chacun voit.
        if (query.get('dao') === 'all' && [...query.keys()].length === 1) {
          const { data, error } = await db.rpc('work_contracts_dao_v1', {});
          return error ? error.code === '42501' ? fail(403, 'FORBIDDEN', 'Cette liste est réservée à l’équipe D.A.O.') : refused(error) : Response.json({ data }, { headers });
        }
        const awardId = query.get('award_id'); const format = query.get('format'); const amendmentId = query.get('amendment_id');
        if ([...query.keys()].some(key => !['award_id', 'format', 'amendment_id'].includes(key)) || (awardId !== null && !UUID.test(awardId)) || (format !== null && (format !== 'pdf' || !awardId)) || (amendmentId !== null && (format !== 'pdf' || !UUID.test(amendmentId))))
          return fail(400, 'BAD_REQUEST', 'Paramètres invalides.');
        if (format !== 'pdf') return await snapshot(awardId?.toLowerCase() ?? null);
        const { data, error } = await db.rpc('work_contracts_v1', { p_award_id: awardId!.toLowerCase() });
        if (error) return refused(error);
        const source = amendmentId ? data?.amendments?.find((item: { id: string }) => item.id === amendmentId.toLowerCase()) : data?.contract;
        if (!source) return fail(404, 'NOT_FOUND', amendmentId ? 'Avenant introuvable.' : 'Aucun contrat n’est préparé.');
        const pdf = workContractPdf(source);
        return new Response(pdf.bytes as BodyInit, { headers: { ...headers, 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${pdf.filename}"`, 'X-Content-Type-Options': 'nosniff' } });
      }
      if (request.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.');
      const raw = await request.text();
      if (raw.length > 32_000) return fail(413, 'PAYLOAD_TOO_LARGE', 'Commande trop volumineuse.');
      let body: any;
      try { body = JSON.parse(raw); } catch { return fail(400, 'BAD_REQUEST', 'Corps JSON invalide.'); }
      // L'Artisan titulaire n'est pas toujours membre du chantier : la base autorise le document d'après son contrat.
      if (body?.action === 'upload') {
        const { contractId, name, mime, size } = body;
        if (Object.keys(body).length !== 5 || typeof contractId !== 'string' || !UUID.test(contractId) || typeof name !== 'string' || typeof mime !== 'string' || !Number.isSafeInteger(size))
          return fail(400, 'BAD_REQUEST', 'Fichier refusé.');
        const { data, error } = await db.rpc('work_contract_document_v1', { p_contract_id: contractId.toLowerCase(), p_original_name: name, p_mime_type: mime, p_size_bytes: size });
        if (error?.code === '22023') return fail(400, 'FILE', 'Fichier refusé : PDF, JPG, PNG ou WebP, 20 Mo au maximum.');
        if (error) return refused(error);
        return Response.json({ data: { ...data, token: await signUpload(data.path) } }, { headers });
      }
      // Les actions en ligne nomment aussi l'attribution affichée, pour rendre l'écran à jour.
      const { viewAwardId, ...rest } = body && typeof body === 'object' && !Array.isArray(body) ? body : {} as any;
      const command = normalizeWorkContractCommand(rest);
      if (!command) return fail(400, 'BAD_REQUEST', 'Demande invalide : vérifiez le texte, le motif ou le document.');
      const written = command.input.clauses ?? command.input.changes;
      if (written && !pdfPrintable(written.replace(/[\r\n\t]/g, ' ')))
        return fail(400, 'LATIN_ONLY', 'Le PDF ne sait pas encore écrire l’arabe ni les symboles spéciaux. Écrivez les conditions en lettres latines, ou ajoutez-les à la main sur le papier.');
      if (command.action === 'esign_send' || command.action === 'esign_refresh') {
        if (typeof viewAwardId !== 'string' || !UUID.test(viewAwardId)) return fail(400, 'BAD_REQUEST', 'Demande invalide.');
        return await electronic(command.action, command.input.contractId, viewAwardId.toLowerCase(), actor.id);
      }
      if (command.action === 'deposit' || command.action === 'dao_sign') {
        const check = (step: 'read' | 'approve') => service().rpc('work_contract_document_check_v1', { p_contract_id: command.input.contractId, p_document_id: command.input.documentId, p_actor: actor.id, p_step: step });
        const { data: file, error: unread } = await check('read');
        if (unread) return refused(unread);
        if (file.status === 'quarantined') {
          const bytes = await readUpload(file.path);
          if (!bytes || !contractFileMatches(bytes, file.mime, Number(file.size))) return fail(400, 'FILE', 'Ce fichier est illisible ou incomplet. Déposez de nouveau le contrat signé en PDF, JPG, PNG ou WebP.');
          const approved = await check('approve');
          if (approved.error) return refused(approved.error);
        }
      }
      if (command.action === 'dao_sign' || command.action === 'dao_return') {
        const { data, error } = await db.rpc('work_contract_dao_command_v1', { p_action: command.action, p_input: command.input, p_idempotency_key: command.key });
        return error ? refused(error) : Response.json({ data }, { headers });
      }
      let pending: { ref: string; apiKey: string } | null = null;
      if (command.action === 'esign_cancel') {
        // La lecture échoue si l'envoi n'a jamais abouti : rien à annuler chez le prestataire.
        const { data } = await service().rpc('work_contract_esign_context_v1', { p_contract_id: command.input.contractId, p_actor: actor.id, p_step: 'read' });
        if (data?.providerRef) pending = { ref: data.providerRef, apiKey: data.apiKey };
      }
      const { data, error } = await db.rpc('work_contract_command_v1', { p_action: command.action, p_input: command.input, p_idempotency_key: command.key });
      if (error) return refused(error);
      if (pending) await transport(pending.apiKey).cancelTestRequest(pending.ref).catch(() => undefined);
      return Response.json({ data }, { headers });
    } catch {
      return fail(503, 'UNAVAILABLE', UNAVAILABLE);
    }
  };
}

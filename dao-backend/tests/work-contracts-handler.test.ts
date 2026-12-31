import { DropboxSignRefusal } from '../src/integrations/providers/dropboxSignTestTransport.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { contractFileMatches, createWorkContractsHandler, normalizeWorkContractCommand, workContractError } from '../src/server/workContractsHandler.js';
import { workContractPdf, type WorkContractDocument } from '../src/services/WorkContractPdf.js';

const A = '1a2b3c4d-1111-4222-8333-444455556666';
const C = '2a2b3c4d-1111-4222-8333-444455556666';
const D = '3a2b3c4d-1111-4222-8333-444455556666';
const U1 = '4a2b3c4d-1111-4222-8333-444455556666';
const U2 = '5a2b3c4d-1111-4222-8333-444455556666';
const key = 'ctr-key-0001';
const document: WorkContractDocument = { reference: 'CT-1A2B3C4D', contentHash: 'ab'.repeat(32), preparedAt: '2026-12-25T00:30:00Z', content: {
  projectTitle: 'Villa à Sousse', clientName: 'Leïla Trabelsi', contractorName: 'Bâti Sahel', currency: 'TND', agreedMillimes: '42000000', changesMillimes: '1500000', totalMillimes: '43500000',
  lots: [{ title: 'Gros œuvre', scope: 'Fondations, poteaux et dalle.', inclusions: 'Béton et ferraillage', exclusions: 'Terrassement', durationDays: 45, amountMillimes: '42000000' }],
  terms: { planned_start_date: '2027-01-15', duration_days: 45, execution_terms: 'Accès dès 7 h.', installments: [{ label: 'Fin des fondations', due_date: '2027-02-01', amount_millimes: 15000000 }] }, termsVersion: 2, clauses: 'Nettoyage chaque semaine.' } };

test('work contract commands (#900): known fields only, reason and clauses bounded', () => {
  assert.deepEqual(normalizeWorkContractCommand({ action: 'prepare', idempotencyKey: key, awardId: A.toUpperCase(), clauses: ' Accès dès 7 h. ' }), { action: 'prepare', key, input: { awardId: A, clauses: 'Accès dès 7 h.' } });
  assert.deepEqual(normalizeWorkContractCommand({ action: 'deposit', idempotencyKey: key, contractId: C, documentId: D }), { action: 'deposit', key, input: { contractId: C, documentId: D } });
  for (const bad of [{ action: 'sign', idempotencyKey: key, contractId: C }, { action: 'confirm', idempotencyKey: key, contractId: 'x' }, { action: 'confirm', idempotencyKey: key, contractId: C, signed: true },
    { action: 'dispute', idempotencyKey: key, contractId: C }, { action: 'dispute', idempotencyKey: key, contractId: C, reason: 'non' }, { action: 'prepare', idempotencyKey: key, awardId: A, clauses: 'x'.repeat(4001) }, null])
    assert.equal(normalizeWorkContractCommand(bad), null, JSON.stringify(bad));
  assert.equal(workContractError({ code: '42501' }).status, 403);
  assert.equal(workContractError({ code: 'XX000' }).status, 503);
});

test('work contract PDF (#900): frozen content, blanks for identity, never a question mark for Arabic names', () => {
  const pdf = workContractPdf(document); const raw = Buffer.from(pdf.bytes).toString('latin1');
  assert.equal(raw.startsWith('%PDF-1.4'), true); assert.equal(pdf.filename, 'contrat-ct-1a2b3c4d.pdf');
  for (const part of ['43 500 TND', 'CONTRAT DE TRAVAUX', 'Nettoyage chaque semaine.', 'Fin des fondations', 'Le Client']) assert.equal(raw.includes(part), true, part);
  assert.deepEqual(workContractPdf(document).bytes, pdf.bytes, 'same content, same file');
  const arabic = Buffer.from(workContractPdf({ ...document, content: { ...document.content, clientName: 'أحمد', terms: null, clauses: null } }).bytes).toString('latin1');
  assert.equal(arabic.includes('(????)'), false); assert.equal(arabic.includes('Paiement : ____'), true);
  if (process.env.WORK_CONTRACT_PDF) writeFileSync(process.env.WORK_CONTRACT_PDF, pdf.bytes);
});

function harness(options: { send?: () => Promise<any>; complete?: boolean; file?: string | null; status?: string } = {}) {
  const calls: Array<[string, any]> = []; const sent: any[] = []; const cancelled: string[] = [];
  const rpc = (scope: string) => (name: string, args: any) => { calls.push([`${scope}:${name}`, args]);
    if (name === 'work_contract_esign_context_v1') return Promise.resolve({ error: null, data: { ...document, apiKey: 'secret-key', providerRef: args.p_step === 'read' ? 'a'.repeat(40) : null,
      contractor: { userId: U2, name: 'Bâti Sahel', email: 'artisan@example.invalid' }, client: { userId: U1, name: 'Leïla', email: 'client@example.invalid' } } });
    if (name === 'work_contract_document_check_v1') return Promise.resolve({ error: null, data: { status: options.status ?? 'quarantined', path: 'project/x', mime: 'application/pdf', size: 8 } });
    return Promise.resolve({ error: null, data: name === 'work_contract_esign_record_v1' ? null : { awardId: A, contract: document } }); };
  const handler = createWorkContractsHandler({ db: { rpc: rpc('user') }, service: () => ({ rpc: rpc('service') }), resolveActor: async header => header === 'Bearer ok' ? { id: U1 } : null,
    signUpload: async path => `jeton:${path}`, readUpload: async () => options.file === null ? null : Buffer.from(options.file ?? '%PDF-1.4'),
    transport: () => ({ sendTestRequest: async input => { sent.push(input); return options.send ? options.send() : { signatureRequestId: 'a'.repeat(40), testMode: true as const }; },
      readTestStatus: async id => ({ signatureRequestId: id, isComplete: Boolean(options.complete), signedCount: options.complete ? 2 : 1, testMode: true as const, kind: 'test_only' as const }),
      cancelTestRequest: async id => { cancelled.push(id); } }) });
  const post = (body: unknown, authorization = 'Bearer ok') => handler(new Request('https://dao.test/api/contracts/work', { method: 'POST', headers: { authorization }, body: JSON.stringify(body) }));
  return { handler, post, calls, sent, cancelled };
}

test('work contract API (#900): the online trial is reserved, sent once Artisan then Client, and leaks no secret', async () => {
  const h = harness(); const body = { action: 'esign_send', idempotencyKey: key, contractId: C, viewAwardId: A };
  assert.equal((await h.post(body, '')).status, 401);
  const response = await h.post(body); const text = await response.text();
  assert.equal(response.status, 200); assert.equal(/secret-key|@example/.test(text), false);
  assert.deepEqual(h.sent[0].signers.map((s: any) => s.role), ['contractor', 'client']); assert.equal(h.sent[0].legalEffectEnabled, false);
  assert.deepEqual(h.calls.map(c => c[0]), ['service:work_contract_esign_context_v1', 'service:work_contract_esign_record_v1', 'user:work_contracts_v1']);
  assert.equal(h.calls[1][1].p_event, 'esign_sent');
});

test('work contract API (#900): a failed trial is released, a finished one is only « completed », a cancelled one is stopped', async () => {
  const failing = harness({ send: async () => { throw new Error('DROPBOX_TEST_REQUEST_FAILED'); } });
  assert.equal((await failing.post({ action: 'esign_send', idempotencyKey: key, contractId: C, viewAwardId: A })).status, 502);
  assert.equal(failing.calls.at(-1)![1].p_event, 'esign_cancelled');
  const refused = harness({ send: async () => { throw new DropboxSignRefusal(400, 'bad_request'); } });
  assert.match((await (await refused.post({ action: 'esign_send', idempotencyKey: key, contractId: C, viewAwardId: A })).json() as any).error, /refusé l’essai \(400 · bad_request\)/);
  const plan = harness({ send: async () => { throw new DropboxSignRefusal(403, 'forbidden : In test mode, you can only send emails to your own email address.'); } });
  const limited = await (await plan.post({ action: 'esign_send', idempotencyKey: key, contractId: C, viewAwardId: A })).json() as any;
  assert.equal(limited.code, 'ESIGN_PLAN'); assert.match(limited.error, /abonnement actuel de D\.A\.O\./); assert.doesNotMatch(limited.error, /forbidden/);
  assert.equal(plan.calls.at(-1)![1].p_event, 'esign_cancelled');
  const pending = harness(); const waiting = await (await pending.post({ action: 'esign_refresh', idempotencyKey: key, contractId: C, viewAwardId: A })).json() as any;
  assert.equal(waiting.data.esignSigned, 1); assert.equal(pending.calls.some(c => c[1].p_event), false);
  const done = harness({ complete: true }); await done.post({ action: 'esign_refresh', idempotencyKey: key, contractId: C, viewAwardId: A });
  assert.equal(done.calls[1][1].p_event, 'esign_completed');
  const stop = harness(); assert.equal((await stop.post({ action: 'esign_cancel', idempotencyKey: key, contractId: C })).status, 200);
  assert.deepEqual(stop.cancelled, ['a'.repeat(40)]);
});

test('work contract API (#900): the signed copy is authorized by the contract, then gets one upload link', async () => {
  const h = harness(); const file = { action: 'upload', contractId: C, name: 'contrat.pdf', mime: 'application/pdf', size: 1000 };
  assert.equal((await h.post(file)).status, 200);
  assert.deepEqual(h.calls, [['user:work_contract_document_v1', { p_contract_id: C, p_original_name: 'contrat.pdf', p_mime_type: 'application/pdf', p_size_bytes: 1000 }]]);
  for (const bad of [{ ...file, contractId: 'x' }, { ...file, size: '1000' }, { ...file, path: 'project/x' }, { ...file, name: null }]) assert.equal((await h.post(bad)).status, 400);
  assert.equal(h.calls.length, 1);
});

test('work contract API (#900): the file is checked by the server before the deposit, never by the browser', async () => {
  const body = { action: 'deposit', idempotencyKey: key, contractId: C, documentId: D };
  const h = harness(); assert.equal((await h.post(body)).status, 200);
  assert.deepEqual(h.calls.map(c => [c[0], c[1].p_step]), [['service:work_contract_document_check_v1', 'read'], ['service:work_contract_document_check_v1', 'approve'], ['user:work_contract_command_v1', undefined]]);
  assert.equal(h.calls[0][1].p_actor, U1);
  for (const file of [null, 'MZ-1.4xx', '%PDF-1.4 trop long']) { const bad = harness({ file }); assert.equal((await bad.post(body)).status, 400); assert.equal(bad.calls.length, 1); }
  const replay = harness({ status: 'approved', file: null }); assert.equal((await replay.post(body)).status, 200); assert.equal(replay.calls.length, 2);
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]); const jpg = Buffer.from([255, 216, 255, 224]); const webp = Buffer.from('RIFF0000WEBP');
  for (const [bytes, mime] of [[png, 'image/png'], [jpg, 'image/jpeg'], [webp, 'image/webp']] as const) { assert.equal(contractFileMatches(bytes, mime, bytes.length), true, mime); assert.equal(contractFileMatches(bytes, 'application/pdf', bytes.length), false); }
});

test('work contract API (#900): PDF only for a party, Arabic clauses explained instead of printed as question marks', async () => {
  const h = harness();
  const pdf = await h.handler(new Request(`https://dao.test/api/contracts/work?award_id=${A}&format=pdf`, { headers: { authorization: 'Bearer ok' } }));
  assert.equal(pdf.headers.get('content-type'), 'application/pdf'); assert.equal(h.calls[0][0], 'user:work_contracts_v1');
  assert.equal((await h.handler(new Request('https://dao.test/api/contracts/work?format=pdf', { headers: { authorization: 'Bearer ok' } }))).status, 400);
  const refused = await h.post({ action: 'prepare', idempotencyKey: key, awardId: A, clauses: 'التنظيف' });
  assert.equal(refused.status, 400); assert.equal((await refused.json() as any).code, 'LATIN_ONLY');
});

const dao = { name: 'Nadia Exemple', quality: 'Gérante', company: 'Société exemple', taxId: '0000000/A', address: '1 rue de l’Exemple, Tunis' };
const three = { ...document, content: { ...document.content, dao } };

test('three-party contract PDF: every article, the frozen D.A.O. signer and three signature boxes', () => {
  const pdf = workContractPdf(three); const raw = Buffer.from(pdf.bytes).toString('latin1');
  for (let n = 1; n <= 13; n++) assert.equal(raw.includes(`Article ${n}. `), true, `article ${n}`);
  for (let n = 1; n <= 24; n++) assert.equal(raw.includes(`(10.${n}. `), true, `clause 10.${n}`);
  for (const part of ['CONTRAT À TROIS PARTIES', 'Nadia Exemple', '0000000/A', '43 500 TND', 'Fin des fondations', 'Nettoyage chaque semaine.', 'relire par un juriste']) assert.equal(raw.includes(part), true, part);
  assert.equal(raw.includes('(????)'), false); assert.equal(raw.includes('n\x92y est pas partie'), false);
  assert.deepEqual(workContractPdf(three).bytes, pdf.bytes, 'same content, same file');
  if (process.env.THREE_PARTY_PDF) writeFileSync(process.env.THREE_PARTY_PDF, pdf.bytes);
});

test('three-party contract API: only a known choice, a checked final copy and a written reason', async () => {
  assert.deepEqual(normalizeWorkContractCommand({ action: 'prepare', idempotencyKey: key, awardId: A, parties: 'three' })!.input, { awardId: A, parties: 'three' });
  for (const bad of [{ action: 'prepare', awardId: A, parties: 'four' }, { action: 'dao_return', contractId: C }, { action: 'dao_sign', contractId: C }]) assert.equal(normalizeWorkContractCommand({ idempotencyKey: key, ...bad }), null);
  const h = harness(); assert.equal((await h.post({ action: 'dao_sign', idempotencyKey: key, contractId: C, documentId: D })).status, 200);
  assert.deepEqual(h.calls.map(c => c[0]), ['service:work_contract_document_check_v1', 'service:work_contract_document_check_v1', 'user:work_contract_dao_command_v1']);
  const broken = harness({ file: 'MZ' }); assert.equal((await broken.post({ action: 'dao_sign', idempotencyKey: key, contractId: C, documentId: D })).status, 400); assert.equal(broken.calls.length, 1);
  const list = harness(); const get = (query: string) => list.handler(new Request(`https://dao.test/api/contracts/work?${query}`, { headers: { authorization: 'Bearer ok' } }));
  assert.equal((await get('dao=all')).status, 200); assert.deepEqual(list.calls, [['user:work_contracts_dao_v1', {}]]);
  for (const bad of ['dao=mine', `dao=all&award_id=${A}`]) assert.equal((await get(bad)).status, 400);
  assert.equal(workContractError({ code: '42501', hint: 'contract_signer_only' }).code, 'SIGNER_ONLY');
});

const amendment = { number: 1, changes: 'Dalle de la terrasse agrandie de 12 m².', extraDays: 6, previousMillimes: '42000000', contractReference: 'CT-1A2B3C4D', contractSignedAt: '2026-12-20T09:00:00Z' };
const amended = { ...three, reference: 'AV-5E6F7A8B', content: { ...three.content, terms: null, clauses: null, amendment } };

test('amendment PDF: names the untouched contract, the change, the price gap and the same signatures', () => {
  const pdf = workContractPdf(amended); const raw = Buffer.from(pdf.bytes).toString('latin1'); assert.equal(pdf.filename, 'avenant-av-5e6f7a8b.pdf');
  for (const part of ['AVENANT N° 1', 'CT-1A2B3C4D', 'Dalle de la terrasse', '42 000 TND', '+1 500 TND', '43 500 TND', '6 jours', 'Nadia Exemple']) assert.equal(raw.includes(part), true, part);
  const two = Buffer.from(workContractPdf({ ...amended, content: { ...amended.content, dao: null, totalMillimes: '42000000' } }).bytes).toString('latin1');
  assert.equal(two.includes('Nadia Exemple'), false); assert.equal(two.includes('inchang'), true); assert.equal(two.includes('En plus'), false);
  if (process.env.AMENDMENT_PDF) writeFileSync(process.env.AMENDMENT_PDF, pdf.bytes);
});

test('amendment API: the price is never sent, and each PDF is read by its own id', async () => {
  const body = { action: 'amend', idempotencyKey: key, awardId: A, changes: ' Début décalé au 12 janvier. ', extraDays: 6 };
  assert.deepEqual(normalizeWorkContractCommand(body)!.input, { awardId: A, changes: 'Début décalé au 12 janvier.', extraDays: '6' });
  for (const bad of [{ changes: '' }, { changes: 'non' }, { extraDays: 0 }, { extraDays: 1000 }, { extraDays: '6' }, { totalMillimes: '1' }]) assert.equal(normalizeWorkContractCommand({ ...body, ...bad }), null, JSON.stringify(bad));
  const h = harness(); assert.equal((await (await h.post({ ...body, changes: 'التنظيف كل يوم' })).json() as any).code, 'LATIN_ONLY');
  const get = (query: string) => h.handler(new Request(`https://dao.test/api/contracts/work?award_id=${A}&${query}`, { headers: { authorization: 'Bearer ok' } }));
  assert.equal((await get(`amendment_id=${C}`)).status, 400); assert.equal((await get('format=pdf&amendment_id=x')).status, 400); assert.equal((await get(`format=pdf&amendment_id=${C}`)).status, 404);
  assert.equal(workContractError({ code: '23514', hint: 'contract_not_signed' }).code, 'NOT_SIGNED');
});

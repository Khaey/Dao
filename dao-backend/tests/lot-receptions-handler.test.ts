import assert from 'node:assert/strict';
import test from 'node:test';
import { createLotReceptionsHandler, lotReceptionError, normalizeLotReceptionCommand } from '../src/server/lotReceptionsHandler.js';
import { receptionPdf } from '../src/services/ReceptionPdf.js';

const id = '20000000-0000-4000-8000-000000000001', project = '20000000-0000-4000-8000-000000000002', key = 'essai-reception-1';
const content = { projectTitle: 'Villa', lotTitle: 'Gros œuvre', clientName: 'Leïla', contractorName: 'Bâti Sahel', receivedOn: '2026-12-20', outcome: 'with_reserves' as const,
  reserves: [{ id, title: 'Joint à reprendre', severity: 'minor', location: 'Cuisine', dueDate: null }], warranties: [{ label: 'Étanchéité', months: 12, endsOn: '2027-12-20' }], notes: null,
  money: { revisedMillimes: '43500000', confirmedMillimes: '40000000', balanceMillimes: null } };
const reception = { id, reference: 'PV-1A2B3C4D', state: 'confirmed', content, contentHash: 'a'.repeat(64), preparedAt: '2026-12-20T09:00:00Z', confirmedAt: '2026-12-21T09:00:00Z' };

function setup(overrides: { file?: any; bytes?: Uint8Array | null; error?: any } = {}) {
  const calls: Array<[string, any]> = [];
  const db = { rpc: async (name: string, args: any) => { calls.push([name, args]); return { data: name === 'lot_reception_document_v1' ? { documentId: id, path: 'project/x/pv.pdf' } : { lots: [{ reception }] }, error: overrides.error ?? null }; } };
  const service = () => ({ rpc: async (name: string, args: any) => { calls.push([name, args]); return { data: overrides.file ?? { status: 'quarantined', path: 'p', mime: 'application/pdf', size: 8 }, error: null }; } });
  const handler = createLotReceptionsHandler({ db, service, resolveActor: async a => a ? { id: 'actor' } : null, signUpload: async () => 'jeton', readUpload: async () => overrides.bytes === undefined ? new TextEncoder().encode('%PDF-1.4') : overrides.bytes });
  const call = (body?: unknown, query = `project_id=${project}`, auth = true) => handler(new Request(`https://dao.test/api?${query}`, { method: body ? 'POST' : 'GET', headers: auth ? { authorization: 'Bearer x' } : {}, ...(body ? { body: JSON.stringify(body) } : {}) }));
  return { calls, call };
}

test('reception commands accept known fields only', () => {
  const ok = normalizeLotReceptionCommand({ action: 'prepare', idempotencyKey: key, awardItemId: id, receivedOn: '2026-12-20', warranties: [{ label: ' Peinture ', months: 12 }], notes: ' ' });
  assert.deepEqual(ok?.input, { awardItemId: id, receivedOn: '2026-12-20', warranties: [{ label: 'Peinture', months: 12 }] });
  for (const bad of [{ action: 'prepare', awardItemId: id, receivedOn: 'hier' }, { action: 'prepare', awardItemId: id, receivedOn: '2026-12-20', warranties: [{ label: 'Peinture', months: 1.5 }] },
    { action: 'prepare', awardItemId: id, receivedOn: '2026-12-20', signed: true }, { action: 'dispute', receptionId: id }, { action: 'reopen', projectId: project }, { action: 'set_rule', projectId: project, rule: 'always' }, { action: 'toString', projectId: project }])
    assert.equal(normalizeLotReceptionCommand({ idempotencyKey: key, ...bad }), null, JSON.stringify(bad));
  assert.deepEqual(normalizeLotReceptionCommand({ action: 'close', idempotencyKey: key, projectId: project })?.input, { projectId: project });
});

test('reception API requires a session, never caches and downloads the frozen report', async () => {
  const { call } = setup();
  assert.equal((await call(undefined, undefined, false)).status, 401);
  assert.equal((await call(undefined, 'project_id=x')).status, 400);
  const list = await call(); assert.equal(list.status, 200); assert.equal(list.headers.get('cache-control'), 'private, no-store');
  const pdf = await call(undefined, `project_id=${project}&reception_id=${id}`);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf'); assert.match(pdf.headers.get('content-disposition') ?? '', /reception-pv-1a2b3c4d\.pdf/);
  assert.equal((await call(undefined, `project_id=${project}&reception_id=${project}`)).status, 404);
});

test('the signed copy is attached only after its real content is checked', async () => {
  const attach = { action: 'attach', idempotencyKey: key, receptionId: id, documentId: project };
  const good = setup(); assert.equal((await good.call(attach)).status, 200);
  assert.deepEqual(good.calls.map(c => c[1].p_step ?? c[0]), ['read', 'approve', 'lot_reception_command_v1']);
  for (const bytes of [null, new TextEncoder().encode('MZ-faux!')]) {
    const bad = setup({ bytes }); assert.equal((await bad.call(attach)).status, 400); assert.equal(bad.calls.length, 1);
  }
  const upload = await setup().call({ action: 'upload', receptionId: id, name: 'pv.pdf', mime: 'application/pdf', size: 8 });
  assert.equal((await upload.json()).data.token, 'jeton');
});

test('refusals are explained in plain French', async () => {
  assert.equal(lotReceptionError({ code: '23514', hint: 'closure_reception' }).code, 'RECEPTION_REQUIRED');
  assert.equal(lotReceptionError({ code: '42501' }).status, 403); assert.equal(lotReceptionError({ code: 'XX000' }).status, 503);
  const arabic = await setup().call({ action: 'prepare', idempotencyKey: key, awardItemId: id, receivedOn: '2026-12-20', notes: 'ملاحظة' });
  assert.equal((await arabic.json()).code, 'LATIN_ONLY');
});

test('the report states the reserves, warranties and an unknown balance without inventing them', () => {
  const read = (state: string, extra = {}) => Buffer.from(receptionPdf({ ...reception, state, content: { ...content, ...extra } }).bytes).toString('latin1');
  assert.match(read('confirmed'), /Joint \\340 reprendre|Joint à reprendre/); assert.match(read('confirmed'), /pr\\351ciser par les parties|préciser par les parties/);
  assert.match(read('to_confirm'), /Pas encore donn/); assert.match(read('confirmed', { warranties: [], reserves: [], outcome: 'without_reserves' }), /pr\\351vues par la loi|prévues par la loi/);
});

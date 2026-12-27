import test from 'node:test';
import assert from 'node:assert/strict';
import { createLotPaymentsHandler, lotPaymentErrorMessage, normalizeLotPaymentCommand, validTunisianRib } from '../src/server/lotPaymentsHandler.js';

const P = '0f9fd432-1111-4222-8333-444455556666';
const A = '1a2b3c4d-1111-4222-8333-444455556666';
const V = '2a2b3c4d-1111-4222-8333-444455556666';
const D = '3a2b3c4d-1111-4222-8333-444455556666';
const declare = { action: 'declare', idempotencyKey: 'pay-key-0001', awardItemId: A, kind: 'advance', amountMillimes: '2100000', paidOn: '2026-12-01', method: 'transfer' };

test('payment commands (#850): whole positive millimes, real date, known fields only', () => {
  assert.deepEqual(normalizeLotPaymentCommand({ ...declare, awardItemId: A.toUpperCase(), amountMillimes: 2100000, note: ' Virement ', documentIds: [D, D.toUpperCase()], installmentNo: 2, historyComplete: true }),
    { action: 'declare', key: 'pay-key-0001', input: { awardItemId: A, kind: 'advance', amountMillimes: '2100000', paidOn: '2026-12-01', method: 'transfer', note: 'Virement', installmentNo: 2, documentIds: [D], historyComplete: true } });
  assert.deepEqual(normalizeLotPaymentCommand({ action: 'confirm', idempotencyKey: 'pay-key-0002', paymentId: V }), { action: 'confirm', key: 'pay-key-0002', input: { paymentId: V } });
  assert.deepEqual(normalizeLotPaymentCommand({ action: 'dispute', idempotencyKey: 'pay-key-0003', paymentId: V, reason: ' Montant non reçu ' }), { action: 'dispute', key: 'pay-key-0003', input: { paymentId: V, reason: 'Montant non reçu' } });
  for (const bad of [
    { ...declare, amountMillimes: '0' }, { ...declare, amountMillimes: '-1' }, { ...declare, amountMillimes: 1.5 }, { ...declare, amountMillimes: '1000000000000000' },
    { ...declare, paidOn: '2026-02-30' }, { ...declare, paidOn: '01/12/2026' }, { ...declare, kind: 'refund' }, { ...declare, method: 'wallet' },
    { ...declare, state: 'confirmed' }, { ...declare, awardItemId: 'x' }, { ...declare, idempotencyKey: 'short' }, { ...declare, documentIds: ['x'] }, { ...declare, historyComplete: 'yes' },
    { action: 'confirm', idempotencyKey: 'pay-key-0002', paymentId: V, amountMillimes: '1' },
    { action: 'dispute', idempotencyKey: 'pay-key-0002', paymentId: V }, { action: 'correct', ...declare, awardItemId: undefined, paymentId: V },
    { action: 'attach', idempotencyKey: 'pay-key-0002', paymentId: V, documentIds: [] },
    { action: 'pay', idempotencyKey: 'pay-key-0002', paymentId: V }, { action: 'toString', idempotencyKey: 'pay-key-0002', paymentId: V },
  ]) assert.equal(normalizeLotPaymentCommand(bad), null, JSON.stringify(bad));
});

const RIB = '10006035183598478831';
const request = { action: 'request', idempotencyKey: 'pay-key-0010', awardItemId: A, kind: 'settlement', label: ' Fin de la dalle ', amountMillimes: '4000000', accountHolder: 'Sami Ben Ali', rib: '10 006 0351835984788 31' };
test('payment requests (#880): label, holder and RIB are checked, transfer is linked to its request', () => {
  assert.equal(validTunisianRib(RIB), true);
  for (const bad of ['10006035183598478832', '0'.repeat(20), '1000603518359847883', 'TN5910006035183598478831']) assert.equal(validTunisianRib(bad), false, bad);
  assert.deepEqual(normalizeLotPaymentCommand({ ...request, installmentNo: 1 }),
    { action: 'request', key: 'pay-key-0010', input: { awardItemId: A, kind: 'settlement', amountMillimes: '4000000', installmentNo: 1, label: 'Fin de la dalle', accountHolder: 'Sami Ben Ali', rib: RIB } });
  assert.equal(normalizeLotPaymentCommand({ ...declare, requestId: V })?.input.requestId, V);
  for (const bad of [{ ...request, label: 'x' }, { ...request, accountHolder: '' }, { ...request, rib: 1 }, { ...request, amountMillimes: '0' }, { ...request, paidOn: '2026-12-01' }, { ...request, installmentNo: 0 },
    { ...declare, requestId: 'x' }, { action: 'request_refuse', idempotencyKey: 'pay-key-0011', requestId: V }, { action: 'request_withdraw', idempotencyKey: 'pay-key-0011', paymentId: V }])
    assert.equal(normalizeLotPaymentCommand(bad), null, JSON.stringify(bad));
  assert.equal(lotPaymentErrorMessage({ code: '23514', hint: 'payment_request_over' }).status, 409);
});

test('card link and D.A.O. check: known providers only, bank account optional with a link, a correction needs a note', () => {
  const link = 'https://gateway.konnect.network/pay?payment_ref=abc', { accountHolder, rib, ...bare } = request;
  assert.deepEqual(normalizeLotPaymentCommand({ ...bare, paymentLink: link })?.input, { awardItemId: A, kind: 'settlement', amountMillimes: '4000000', label: 'Fin de la dalle', paymentLink: link });
  assert.equal(normalizeLotPaymentCommand({ ...request, paymentLink: link })?.input.rib, RIB);
  for (const bad of [bare, { ...bare, paymentLink: link, rib }, { ...bare, paymentLink: 'https://evil.tn/konnect.network/' }, { ...bare, paymentLink: 'https://konnect.network.evil.tn/pay' }, { ...bare, paymentLink: 'javascript:alert(1)' }])
    assert.equal(normalizeLotPaymentCommand(bad), null, JSON.stringify(bad));
  const check = { idempotencyKey: 'pay-key-0012', requestId: V };
  assert.deepEqual(normalizeLotPaymentCommand({ ...check, action: 'check_verify' })?.input, { requestId: V });
  assert.deepEqual(normalizeLotPaymentCommand({ ...check, action: 'check_fix', note: ' Gaine oubliée ' })?.input, { requestId: V, note: 'Gaine oubliée' });
  for (const bad of [{ ...check, action: 'check_fix' }, { ...check, action: 'check_fix', note: 'non' }, { ...check, action: 'check_verify', reason: 'Motif' }]) assert.equal(normalizeLotPaymentCommand(bad), null, JSON.stringify(bad));
});

test('steps to check: the database picks the rows and photos, the server only signs those', async () => {
  const signed: string[][] = [], calls: any[] = [];
  const db = { rpc: async (name: string, args: any) => { calls.push([name, args]); return { data: { rows: [{ requestId: V, photos: args.p_request_id ? [{ documentId: D }] : null }] }, error: null }; } };
  const api = createLotPaymentsHandler(db, async () => ({ id: 'actor' }), async ids => { signed.push(ids); return { [D]: 'https://files.test/photo' }; });
  const get = (query: string) => api(new Request(`https://dao.test/api/projects/payments?${query}`));
  assert.equal((await get('checks=all')).status, 200); assert.deepEqual(signed, []);
  assert.equal((await (await get(`checks=${V}`)).json()).data.rows[0].photos[0].url, 'https://files.test/photo'); assert.deepEqual(signed, [[D]]);
  assert.equal((await get('checks=x')).status, 400); assert.equal((await get(`checks=all&project_id=${P}`)).status, 400);
  assert.deepEqual(calls, [['lot_payment_checks_v1', { p_request_id: null }], ['lot_payment_checks_v1', { p_request_id: V }]]);
});

test('money held by a third party: strict shapes, its own RPCs, readable refusals', async () => {
  const base = { idempotencyKey: 'pay-key-0013', depositId: V }, declare = { action: 'held_declare', idempotencyKey: 'pay-key-0013', awardId: A, installmentNo: 1, amountMillimes: '4000000', reference: 'DAO-0A1B2C3D' };
  assert.deepEqual(normalizeLotPaymentCommand(declare)?.input, { awardId: A, installmentNo: 1, amountMillimes: '4000000', reference: 'DAO-0A1B2C3D' });
  assert.deepEqual(normalizeLotPaymentCommand({ ...base, action: 'held_receive', reference: ' VIR-1 ', date: '2026-12-26' })?.input, { depositId: V, reference: 'VIR-1', date: '2026-12-26' });
  assert.deepEqual(normalizeLotPaymentCommand({ ...base, action: 'held_ready', accountHolder: ' Sami ', rib: request.rib })?.input, { depositId: V, accountHolder: 'Sami', rib: RIB });
  assert.deepEqual(normalizeLotPaymentCommand({ ...base, action: 'held_verify' })?.input, { depositId: V });
  for (const bad of [{ ...declare, reference: 'DAO-1' }, { ...declare, installmentNo: 0 }, { ...declare, amountMillimes: 4000000 }, { ...base, action: 'held_receive', reference: 'VIR-1', date: '2026-02-30' }, { ...base, action: 'held_release', date: '2026-12-26' },
    { ...base, action: 'held_ready' }, { ...base, action: 'held_fix' }, { ...base, action: 'held_missing', note: 'non' }, { ...base, action: 'held_return_request' }, { ...base, action: 'held_withdraw', note: 'Erreur de ma part' }]) assert.equal(normalizeLotPaymentCommand(bad), null, JSON.stringify(bad));
  const calls: any[] = [], db = { rpc: async (name: string, args: any) => { calls.push([name, args]); return { data: { rows: [] }, error: null }; } }, api = createLotPaymentsHandler(db, async () => ({ id: 'actor' })), url = 'https://dao.test/api/projects/payments';
  assert.equal((await api(new Request(`${url}?held=all`))).status, 200); assert.equal((await api(new Request(`${url}?held=${V}`))).status, 200); assert.equal((await api(new Request(`${url}?held=all&checks=all`))).status, 400);
  assert.equal((await api(new Request(url, { method: 'POST', body: JSON.stringify(declare) }))).status, 200);
  assert.deepEqual(calls.map(c => c[0]), ['held_payments_v1', 'held_payments_v1', 'lot_held_command_v1']); assert.deepEqual(calls[1][1], { p_deposit_id: V });
  assert.equal(lotPaymentErrorMessage({ code: '23514', hint: 'payment_held_closed' }).status, 409);
});

test('payment errors (#850): readable, no SQL leak', () => {
  assert.equal(lotPaymentErrorMessage({ code: '42501', hint: 'payment_other_party' }).code, 'OTHER_PARTY');
  assert.equal(lotPaymentErrorMessage({ code: '23514', hint: 'payment_closed' }).status, 409);
  assert.equal(lotPaymentErrorMessage({ code: '23505' }).status, 409);
  assert.equal(lotPaymentErrorMessage({ code: 'XX000', message: 'relation secrète' }).message.includes('secrète'), false);
});

test('payment handler (#850): JWT required, allowlisted RPCs, private no-store responses', async () => {
  const calls: Array<{ name: string; args: any }> = [];
  const db = { rpc: async (name: string, args: any) => { calls.push({ name, args }); return { data: { projectId: P, lots: [] }, error: null }; } };
  const api = createLotPaymentsHandler(db, async auth => auth === 'Bearer valid' ? { id: 'actor' } : null);
  const url = 'https://dao.test/api/projects/payments', auth = { authorization: 'Bearer valid' };
  assert.equal((await api(new Request(`${url}?project_id=${P}`))).status, 401);
  const read = await api(new Request(`${url}?project_id=${P}`, { headers: auth }));
  assert.equal(read.status, 200); assert.equal(read.headers.get('cache-control'), 'private, no-store');
  assert.equal((await api(new Request(`${url}?project_id=${P}&x=1`, { headers: auth }))).status, 400);
  assert.equal((await api(new Request(url, { method: 'POST', headers: auth, body: JSON.stringify(declare) }))).status, 200);
  assert.equal((await api(new Request(url, { method: 'POST', headers: auth, body: '{' }))).status, 400);
  assert.equal((await api(new Request(url, { method: 'POST', headers: auth, body: JSON.stringify(request) }))).status, 200);
  assert.deepEqual(calls.map(c => c.name), ['lot_payments_snapshot_v1', 'lot_payment_command_v1', 'lot_payment_request_command_v1']);
  assert.equal((await api(new Request(url, { method: 'DELETE', headers: auth }))).status, 405);
});

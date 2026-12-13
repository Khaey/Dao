import test from 'node:test';
import assert from 'node:assert/strict';
import { createLotScopeChangesHandler, normalizeScopeChangeCommand, normalizeScopePriceCommand, scopeChangeErrorMessage } from '../src/server/lotScopeChangesHandler.js';

const P = '0f9fd432-1111-4222-8333-444455556666';
const A = '1a2b3c4d-1111-4222-8333-444455556666';
const S = '2a2b3c4d-1111-4222-8333-444455556666';
const W = '3a2b3c4d-1111-4222-8333-444455556666';
const C = '4a2b3c4d-1111-4222-8333-444455556666';

test('scope change commands: strict shape, lower-cased ids, no price or quantity accepted', () => {
  assert.deepEqual(normalizeScopeChangeCommand({ action: 'propose', idempotencyKey: 'sc-key-0001', awardItemId: A.toUpperCase(), reason: '  Terrasse demandée  ', items: [{ workId: W.toUpperCase(), subLotId: S }, { label: ' Pergola ' }] }),
    { action: 'propose', key: 'sc-key-0001', input: { awardItemId: A, reason: 'Terrasse demandée', items: [{ subLotId: S, workId: W }, { subLotId: null, label: 'Pergola' }] } });
  assert.deepEqual(normalizeScopeChangeCommand({ action: 'accept', idempotencyKey: 'sc-key-0002', changeId: C }), { action: 'accept', key: 'sc-key-0002', input: { changeId: C } });
  assert.deepEqual(normalizeScopeChangeCommand({ action: 'reject', idempotencyKey: 'sc-key-0003', changeId: C, reason: 'Hors périmètre' }), { action: 'reject', key: 'sc-key-0003', input: { changeId: C, reason: 'Hors périmètre' } });
  for (const bad of [
    { action: 'propose', idempotencyKey: 'sc-key-0001', awardItemId: A, reason: 'Terrasse', items: [{ workId: W, priceMillimes: 1000 }] },
    { action: 'propose', idempotencyKey: 'sc-key-0001', awardItemId: A, reason: 'Terrasse', amountMillimes: 1000, items: [{ workId: W }] },
    { action: 'propose', idempotencyKey: 'sc-key-0001', awardItemId: A, reason: 'Terrasse', items: [{ workId: W, quantity: 3 }] },
    { action: 'propose', idempotencyKey: 'sc-key-0001', awardItemId: A, reason: 'Terrasse', items: [{ workId: W, label: 'Forgé' }] },
    { action: 'propose', idempotencyKey: 'sc-key-0001', awardItemId: A, reason: 'x', items: [{ workId: W }] },
    { action: 'propose', idempotencyKey: 'sc-key-0001', awardItemId: A, reason: 'Terrasse', items: [] },
    { action: 'accept', idempotencyKey: 'sc-key-0001', changeId: C, reason: 'Accord' },
    { action: 'reject', idempotencyKey: 'sc-key-0001', changeId: C },
    { action: 'delete', idempotencyKey: 'sc-key-0001', changeId: C },
    { action: 'accept', idempotencyKey: 'short', changeId: C },
  ]) assert.equal(normalizeScopeChangeCommand(bad), null, JSON.stringify(bad));
});

test('scope change errors: readable, no SQL leak', () => {
  assert.equal(scopeChangeErrorMessage({ code: '23514', hint: 'scope_change_pending' }).code, 'PENDING');
  assert.equal(scopeChangeErrorMessage({ code: '42501', hint: 'scope_change_other_party' }).code, 'OTHER_PARTY');
  assert.equal(scopeChangeErrorMessage({ code: '40001' }).status, 409);
  assert.equal(scopeChangeErrorMessage({ code: 'XX000', message: 'relation secrète' }).message.includes('secrète'), false);
});

test('scope change handler: JWT required, allowlisted RPCs, private no-store responses', async () => {
  const calls: Array<{ name: string; args: any }> = [];
  const db = { rpc: async (name: string, args: any) => { calls.push({ name, args }); return { data: { projectId: P, lots: [] }, error: null }; } };
  const api = createLotScopeChangesHandler(db, async auth => auth === 'Bearer valid' ? { id: 'actor' } : null);
  assert.equal((await api(new Request(`https://dao.test/api/projects/scope-changes?project_id=${P}`))).status, 401);
  const auth = { authorization: 'Bearer valid' };
  const read = await api(new Request(`https://dao.test/api/projects/scope-changes?project_id=${P}`, { headers: auth }));
  assert.equal(read.status, 200); assert.equal(read.headers.get('cache-control'), 'private, no-store');
  assert.equal((await api(new Request(`https://dao.test/api/projects/scope-changes?project_id=${P}&x=1`, { headers: auth }))).status, 400);
  const posted = await api(new Request('https://dao.test/api/projects/scope-changes', { method: 'POST', headers: auth, body: JSON.stringify({ action: 'accept', idempotencyKey: 'sc-key-0009', changeId: C }) }));
  assert.equal(posted.status, 200);
  assert.deepEqual(calls.map(c => c.name), ['lot_scope_changes_snapshot_v1', 'lot_scope_change_command_v1']);
  assert.deepEqual(calls[1].args, { p_action: 'accept', p_input: { changeId: C }, p_idempotency_key: 'sc-key-0009' });
  assert.equal((await api(new Request('https://dao.test/api/projects/scope-changes', { method: 'DELETE', headers: auth }))).status, 405);
});

const R = '5a2b3c4d-1111-4222-8333-444455556666';
test('scope price commands (#619 C7): whole positive millimes, nature required, decisions by id', () => {
  assert.deepEqual(normalizeScopePriceCommand({ action: 'price_propose', idempotencyKey: 'pr-key-0001', changeId: C.toUpperCase(), effect: 'plus_value', amountMillimes: 3230000 }),
    { action: 'price_propose', key: 'pr-key-0001', input: { changeId: C, effect: 'plus_value', amountMillimes: '3230000' } });
  assert.deepEqual(normalizeScopePriceCommand({ action: 'price_counter', idempotencyKey: 'pr-key-0002', changeId: C, priceId: R, effect: 'moins_value', amountMillimes: '450000', reason: ' Fourniture du Client ' }),
    { action: 'price_counter', key: 'pr-key-0002', input: { changeId: C, priceId: R, effect: 'moins_value', amountMillimes: '450000', reason: 'Fourniture du Client' } });
  assert.deepEqual(normalizeScopePriceCommand({ action: 'price_accept', idempotencyKey: 'pr-key-0003', changeId: C, priceId: R }), { action: 'price_accept', key: 'pr-key-0003', input: { changeId: C, priceId: R } });
  for (const bad of [
    { action: 'price_propose', idempotencyKey: 'pr-key-0001', changeId: C, effect: 'plus_value', amountMillimes: 0 },
    { action: 'price_propose', idempotencyKey: 'pr-key-0001', changeId: C, effect: 'plus_value', amountMillimes: -10 },
    { action: 'price_propose', idempotencyKey: 'pr-key-0001', changeId: C, effect: 'plus_value', amountMillimes: 12.5 },
    { action: 'price_propose', idempotencyKey: 'pr-key-0001', changeId: C, effect: 'plus_value', amountMillimes: '1e6' },
    { action: 'price_propose', idempotencyKey: 'pr-key-0001', changeId: C, effect: 'plus_value', amountMillimes: '1000000000000000' },
    { action: 'price_propose', idempotencyKey: 'pr-key-0001', changeId: C, effect: 'gratuit', amountMillimes: 1000 },
    { action: 'price_propose', idempotencyKey: 'pr-key-0001', changeId: C, effect: 'plus_value', amountMillimes: 1000, awardMillimes: 1 },
    { action: 'price_accept', idempotencyKey: 'pr-key-0001', changeId: C, priceId: R, amountMillimes: 1 },
    { action: 'price_accept', idempotencyKey: 'pr-key-0001', changeId: C },
    { action: 'price_reject', idempotencyKey: 'pr-key-0001', changeId: C, priceId: R },
    { action: 'price_counter', idempotencyKey: 'pr-key-0001', changeId: C, priceId: R, effect: 'plus_value', amountMillimes: 1000 },
    { action: 'price_delete', idempotencyKey: 'pr-key-0001', changeId: C, priceId: R },
  ]) assert.equal(normalizeScopePriceCommand(bad), null, JSON.stringify(bad));
  assert.equal(scopeChangeErrorMessage({ code: '42501', hint: 'scope_price_other_party' }).code, 'OTHER_PARTY');
  assert.equal(scopeChangeErrorMessage({ code: '23514', hint: 'scope_price_pending' }).status, 409);
});

test('scope price handler routes price actions to their own RPC only', async () => {
  const calls: Array<{ name: string; args: any }> = [];
  const db = { rpc: async (name: string, args: any) => { calls.push({ name, args }); return { data: { projectId: P, lots: [] }, error: null }; } };
  const api = createLotScopeChangesHandler(db, async () => ({ id: 'actor' }));
  const post = (body: unknown) => api(new Request('https://dao.test/api/projects/scope-changes', { method: 'POST', headers: { authorization: 'Bearer valid' }, body: JSON.stringify(body) }));
  assert.equal((await post({ action: 'price_accept', idempotencyKey: 'pr-key-0010', changeId: C, priceId: R })).status, 200);
  assert.equal((await post({ action: 'price_accept', idempotencyKey: 'pr-key-0011', changeId: C })).status, 400);
  assert.equal((await post({ action: 'accept', idempotencyKey: 'pr-key-0012', changeId: C, amountMillimes: '1' })).status, 400);
  assert.deepEqual(calls, [{ name: 'lot_scope_change_price_command_v1', args: { p_action: 'price_accept', p_input: { changeId: C, priceId: R }, p_idempotency_key: 'pr-key-0010' } }]);
});

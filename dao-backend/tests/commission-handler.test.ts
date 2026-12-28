import test from 'node:test';
import assert from 'node:assert/strict';
import { commissionError, createCommissionHandler, normalizeCommissionCommand } from '../src/server/commissionHandler.js';

const id = '0f9fd432-1111-4222-8333-444455556666', idempotencyKey = 'com-key-0001', url = 'https://dao.test/api/projects/commission';
const set = { action: 'set', idempotencyKey, projectId: id, mode: 'percent', rateBps: 200 };

test('commission commands: one exact shape per way of paying', () => {
  for (const good of [set, { action: 'set', idempotencyKey, projectId: id, mode: 'fixed', fixedMillimes: '1200000' }, { action: 'set', idempotencyKey, projectId: id, mode: 'none' },
    { action: 'accept', idempotencyKey, projectId: id, termsId: id }, { action: 'declare', idempotencyKey, projectId: id, amountMillimes: '238000' }, { action: 'reject', idempotencyKey, transferId: id, reason: 'Rien reçu' }])
    assert.ok(normalizeCommissionCommand(good), JSON.stringify(good));
  for (const bad of [{ ...set, rateBps: 0 }, { ...set, rateBps: 2.5 }, { ...set, fixedMillimes: '1' }, { ...set, mode: 'none' }, { ...set, mode: 'fixed' }, { ...set, idempotencyKey: 'x' }, { ...set, action: 'constructor' },
    { action: 'declare', idempotencyKey, projectId: id, amountMillimes: '0' }, { action: 'accept', idempotencyKey, projectId: id }, { action: 'reject', idempotencyKey, transferId: id, reason: 'non' }, null, []])
    assert.equal(normalizeCommissionCommand(bad), null, JSON.stringify(bad));
});

test('commission handler: session required, project or Admin list, no SQL detail leaked', async () => {
  const calls: any[] = []; let error: any = null;
  const db = { rpc: async (name: string, args?: any) => { calls.push([name, args]); return { data: error ? null : { ok: true }, error }; } };
  const handler = createCommissionHandler(db, async () => ({ id }));
  assert.equal((await createCommissionHandler(db, async () => null)(new Request(url))).status, 401); assert.equal(calls.length, 0);
  await handler(new Request(url)); await handler(new Request(`${url}?project_id=${id}`)); await handler(new Request(url, { method: 'POST', body: JSON.stringify(set) }));
  assert.deepEqual(calls.map(c => c[0]), ['commission_admin_v1', 'commission_v1', 'commission_command_v1']);
  assert.equal((await handler(new Request(`${url}?project_id=1`))).status, 400); assert.equal(calls.length, 3);
  error = { code: 'XX000', message: 'relation secrète' };
  const down = await handler(new Request(url)); assert.equal(down.status, 503); assert.equal((await down.text()).includes('secrète'), false);
  assert.equal(commissionError({ code: '23514', hint: 'commission_account' }).code, 'NO_ACCOUNT'); assert.equal(commissionError({ code: '42501' }).status, 403);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { BtpTakeoffService } from '../src/services/BtpTakeoffService.js';

const P = '11111111-1111-4111-8111-111111111111', W = '22222222-2222-4222-8222-222222222222';
const base = { action: 'enter_quantity', project_id: P, work_item_id: W, label: 'Fouille', quantity: { value: '12,5'.replace(',', '.'), unit: 'm3' }, idempotency_key: 'quantity-abcdefgh' };
function service() { const calls: any[] = []; return { calls, s: new BtpTakeoffService({ rpc: async (name: string, args: any) => { calls.push({ name, args }); return { ok: true }; } }) }; }

test('quantité directe : appelle la RPC dédiée avec la provenance par défaut', async () => {
  const { s, calls } = service();
  await s.command({ ...base, reference: ' plan A ' });
  assert.equal(calls[0].name, 'btp_takeoff_enter_quantity_v1');
  assert.deepEqual(calls[0].args.p_input, { projectId: P, workItemId: W, scopeKey: 'saisie', label: 'Fouille', quantity: { value: '12.5', unit: 'm3' }, reference: 'plan A' });
});
test('quantité directe : refuse champs inconnus, exécution, quantité absente et correction sans révision', async () => {
  const { s, calls } = service();
  await assert.rejects(s.command({ ...base, price: 10 }));
  await assert.rejects(s.command({ ...base, kind: 'execution' }));
  await assert.rejects(s.command({ ...base, quantity: undefined }));
  await assert.rejects(s.command({ ...base, takeoff_id: '33333333-3333-4333-8333-333333333333' }));
  assert.equal(calls.length, 0);
});

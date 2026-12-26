import test from 'node:test';
import assert from 'node:assert/strict';
import { createSubscriptionsHandler, normalizeSubscriptionCommand, subscriptionError } from '../src/server/subscriptionsHandler.js';

const id = '0f9fd432-1111-4222-8333-444455556666', key = 'sub-key-0001', url = 'https://dao.test/api/subscriptions';
const declare = { action: 'declare_payment', idempotencyKey: key, profile: 'contractor', plan: 'pro', months: 3, amountMillimes: '117000' };
const rules = { action: 'set_rules', idempotencyKey: key, enabled: true, trialDays: 30, reminderDays: 7, graceDays: 15, accountHolder: null, rib: null };

test('subscription commands: exact fields, and Admin actions refused to a subscriber', () => {
  assert.deepEqual(normalizeSubscriptionCommand('mine', declare)?.input, { profile: 'contractor', plan: 'pro', months: 3, amountMillimes: '117000' });
  assert.ok(normalizeSubscriptionCommand('admin', rules));
  for (const bad of [{ ...declare, months: 2 }, { ...declare, plan: 'free' }, { ...declare, amountMillimes: 117000 }, { ...declare, userId: id }, { ...declare, idempotencyKey: 'x' },
    { ...declare, action: 'constructor' }, { action: 'confirm', idempotencyKey: key, paymentId: id }, rules, null, []]) assert.equal(normalizeSubscriptionCommand('mine', bad), null, JSON.stringify(bad));
  for (const bad of [{ ...rules, trialDays: 1.5 }, { ...rules, graceDays: 91 }, { ...rules, rib: undefined }, { action: 'end', idempotencyKey: key, userId: id, profile: 'client', reason: 'non' }, declare])
    assert.equal(normalizeSubscriptionCommand('admin', bad), null, JSON.stringify(bad));
});

test('subscription handler: session required, right RPC per scope, no SQL detail leaked', async () => {
  const calls: any[] = []; let error: any = null;
  const db = { rpc: async (name: string, args?: any) => { calls.push([name, args]); return { data: error ? null : { ok: true }, error }; } };
  const make = (scope: 'mine' | 'admin', actor = true) => createSubscriptionsHandler(db, async () => actor ? { id } : null, scope);
  const post = (body: unknown) => new Request(url, { method: 'POST', body: JSON.stringify(body) });
  assert.equal((await make('mine', false)(new Request(url))).status, 401); assert.equal(calls.length, 0);
  assert.equal((await make('mine')(new Request(url))).headers.get('cache-control'), 'private, no-store');
  await make('admin')(new Request(url)); await make('mine')(post(declare)); await make('admin')(post(rules));
  assert.deepEqual(calls.map(c => c[0]), ['subscription_mine_v1', 'subscription_admin_v1', 'subscription_command_v1', 'subscription_admin_command_v1']);
  assert.equal((await make('mine')(post({ ...declare, extra: 1 }))).status, 400); assert.equal(calls.length, 4);
  error = { code: 'XX000', message: 'relation secrète' };
  const down = await make('mine')(new Request(url)); assert.equal(down.status, 503); assert.equal((await down.text()).includes('secrète'), false);
  assert.equal(subscriptionError({ code: '23514', hint: 'subscription_changed' }).status, 409);
  assert.equal(subscriptionError({ code: '42501' }).status, 403);
});

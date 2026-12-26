import assert from 'node:assert/strict';
import test from 'node:test';
import { sharedCatalog } from '../src/server/simulatorHandler.js';

test('public simulator catalog: simultaneous visitors share one read, and a withdrawn price disappears on expiry', async () => {
  let clock = 0, reads = 0, price = 'publié';
  const catalog = sharedCatalog(async () => { reads++; return price; }, 10_000, () => clock);
  assert.deepEqual(await Promise.all(Array.from({ length: 50 }, () => catalog())), Array(50).fill('publié'));
  assert.equal(reads, 1);
  price = 'retiré'; clock = 9_999;
  assert.equal(await catalog(), 'publié');
  clock = 10_000;
  assert.equal(await catalog(), 'retiré');
  assert.equal(reads, 2);
});

test('public simulator catalog: a failure is neither kept nor hidden behind an expired price', async () => {
  let clock = 0, failing = false;
  const catalog = sharedCatalog(async () => { if (failing) throw new Error('base indisponible'); return 'publié'; }, 10_000, () => clock);
  assert.equal(await catalog(), 'publié');
  failing = true; clock = 10_000;
  await assert.rejects(catalog(), /base indisponible/);
  failing = false;
  assert.equal(await catalog(), 'publié');
});

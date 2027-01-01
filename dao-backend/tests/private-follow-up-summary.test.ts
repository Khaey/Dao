import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizePrivateFollowUp, type NotebookLot } from '../src/project-journey/private-follow-up-summary.js';

const tnd = (n: number) => n * 1000;

test('#1114 V2: mixed project, estimated total only on priced lots; noted vs confirmed', () => {
  const s = summarizePrivateFollowUp([
    { lotId: 'm', price: { state: 'confirmed', amount: tnd(20_000) }, payments: [{ id: 'm1', state: 'confirmed', amount: tnd(8000) }] },
    { lotId: 'p', price: { state: 'noted', amount: tnd(6500) }, payments: [{ id: 'p1', state: 'noted', amount: tnd(1000) }] },
    { lotId: 'e', price: { state: 'unknown' }, payments: [] },
  ]);
  assert.equal(s.priceEstimated, tnd(26_500));
  assert.equal(s.priceConfirmed, tnd(20_000));
  assert.equal(s.priceNoted, tnd(6500));
  assert.equal(s.paidConfirmed, tnd(8000));
  assert.equal(s.paidNoted, tnd(1000));
  assert.equal(s.remainingEstimate, tnd(17_500));
  assert.deepEqual([s.pricedLots, s.lots, s.excludedLots], [2, 3, 1]);
  assert.equal(s.perLot[2].remainingEstimate, null);
});

test('#1114 V2: contested payment excluded in full, difference distinct, correction counted once', () => {
  const lot: NotebookLot = { lotId: 'm', price: { state: 'confirmed', amount: tnd(20_000) },
    payments: [{ id: 'advance', state: 'confirmed', amount: tnd(5000) },
      { id: 'reglement', state: 'contested', amount: tnd(3000), counterpartAmount: tnd(2500) }] };
  const contested = summarizePrivateFollowUp([lot]);
  assert.equal(contested.paidConfirmed, tnd(5000));
  assert.equal(contested.paidContested, tnd(3000));
  assert.equal(contested.remainingEstimate, tnd(15_000));
  assert.equal(contested.differenceToResolve, tnd(500));
  const corrected = summarizePrivateFollowUp([{ ...lot, payments: [
    lot.payments[0], { id: 'reglement-correction', state: 'confirmed', amount: tnd(2500) }] }]);
  assert.equal(corrected.paidConfirmed, tnd(7500));
  assert.equal(corrected.remainingEstimate, tnd(12_500));
  assert.equal(corrected.paidContested, 0);
});

test('#1114 V2: unknown or contested price is excluded, unknown is not zero', () => {
  const s = summarizePrivateFollowUp([
    { lotId: 'a', price: { state: 'unknown' }, payments: [{ id: 'a1', state: 'noted', amount: tnd(8000) }] },
    { lotId: 'b', price: { state: 'contested', amount: tnd(9000) }, payments: [] },
  ]);
  assert.equal(s.priceEstimated, null);
  assert.equal(s.remainingEstimate, null);
  assert.equal(s.paidNoted, tnd(8000));
  assert.equal(s.priceContested, tnd(9000));
  assert.equal(summarizePrivateFollowUp([{ lotId: 'zero', price: { state: 'noted', amount: 0 }, payments: [] }]).remainingEstimate, 0);
});

test('#1114 V2: unpriced lot and excess elsewhere cannot offset a priced lot', () => {
  const s = summarizePrivateFollowUp([
    { lotId: 'a', price: { state: 'noted', amount: tnd(5000) }, payments: [{ id: 'ap', state: 'noted', amount: tnd(6000) }] },
    { lotId: 'b', price: { state: 'confirmed', amount: tnd(8000) }, payments: [] },
    { lotId: 'c', price: { state: 'unknown' }, payments: [{ id: 'cp', state: 'noted', amount: tnd(9999) }] },
  ]);
  assert.equal(s.remainingEstimate, tnd(8000));
  assert.equal(s.overpaidEstimate, tnd(1000));
});

test('#1114 V2: unresolved contested amount remains separately identified; never presume zero difference', () => {
  const s = summarizePrivateFollowUp([{ lotId: 'a', price: { state: 'confirmed', amount: tnd(1000) },
    payments: [{ id: 'a1', state: 'contested', amount: tnd(500), counterpartAmount: null }] }]);
  assert.equal(s.contestedPayments, 1);
  assert.equal(s.unknownDisputeDifferences, 1);
  assert.equal(s.remainingEstimate, tnd(1000));
});

test('#1114 V2: duplicates and invalid integer millimes fail closed', () => {
  const a: NotebookLot = { lotId: 'a', price: { state: 'noted', amount: 1 }, payments: [{ id: 'p', state: 'confirmed', amount: 1 }] };
  assert.throws(() => summarizePrivateFollowUp([a, a]), /Duplicate notebook lot/);
  assert.throws(() => summarizePrivateFollowUp([a, { ...a, lotId: 'b' }]), /Duplicate current notebook payment/);
  assert.throws(() => summarizePrivateFollowUp([{ ...a, price: { state: 'noted', amount: -1 } }]), /Invalid millime/);
  assert.throws(() => summarizePrivateFollowUp([{ ...a, price: { state: 'noted', amount: Number.MAX_SAFE_INTEGER } },
    { lotId: 'b', price: { state: 'noted', amount: 1 }, payments: [] }]), /Invalid millime/);
});

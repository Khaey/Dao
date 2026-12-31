import test from 'node:test';
import assert from 'node:assert/strict';
import { describeLotBudgets, summarizeLotBudgets, summarizeArtisanLotBudgets } from '../src/project-journey/budget.js';

const fmt = (millimes: number) => `${millimes / 1000} TND`;

test('aucun budget saisi : état none, jamais 0', () => {
  const s = summarizeLotBudgets([{ budget_millimes: null }, {}]);
  assert.equal(s.state, 'none'); assert.equal(s.unknown, 2); assert.equal(s.comparable, false);
  assert.equal(describeLotBudgets(s, fmt), 'Non renseigné');
});

test('lots sans lot : état none', () => {
  assert.equal(summarizeLotBudgets([]).state, 'none');
});

test('budgets partiels : somme des saisis et nombre de lots sans budget', () => {
  const s = summarizeLotBudgets([{ budget_millimes: 60000000 }, { budget_millimes: null }]);
  assert.equal(s.state, 'partial'); assert.equal(s.total, 60000000); assert.equal(s.comparable, false);
  assert.equal(describeLotBudgets(s, fmt), '60000 TND · 1 lot sans budget');
});

test('budgets complets : comparable au budget du projet', () => {
  const s = summarizeLotBudgets([{ budget_millimes: 60000000 }, { budget_millimes: '15000000' }]);
  assert.equal(s.state, 'complete'); assert.equal(s.total, 75000000); assert.equal(s.comparable, true);
  assert.equal(describeLotBudgets(s, fmt), '75000 TND');
});

test('zéro saisi explicitement : distinct de non renseigné', () => {
  const s = summarizeLotBudgets([{ budget_millimes: 0 }, { budget_millimes: 0 }]);
  assert.equal(s.state, 'zero'); assert.equal(s.zero, 2);
  assert.equal(describeLotBudgets(s, fmt), '0 TND · saisi à zéro');
  const mixed = summarizeLotBudgets([{ budget_millimes: 0 }, { budget_millimes: 5000 }]);
  assert.equal(mixed.state, 'complete');
});

test('#1114 A02: trois lots, un seul artisan, 25 000 TND et consultation sans budget', () => {
  const demolition = { lotId: 'demolition', artisanId: 'artisan-1', budget_millimes: 2_000_000 };
  const result = summarizeArtisanLotBudgets([
    demolition,
    { lotId: 'fondations', artisanId: 'artisan-1', budget_millimes: '8000000' },
    { lotId: 'maconnerie', artisanId: 'artisan-1', budget_millimes: 15_000_000 },
    { lotId: 'plomberie', artisanId: null, budget_millimes: null },
    { ...demolition, budget_millimes: '2000000' }, // same lot in a joined list
  ]);
  assert.equal(result.artisans.length, 1);
  assert.equal(result.artisans[0].budget.total, 25_000_000);
  assert.equal(result.artisans[0].budget.lots, 3);
  assert.equal(result.artisans[0].budget.state, 'complete');
  assert.equal(result.project.total, 25_000_000);
  assert.equal(result.project.lots, 4);
  assert.equal(result.project.state, 'partial');
  assert.equal(result.unassigned.state, 'none');
  assert.equal(describeLotBudgets(result.project, fmt), '25000 TND · 1 lot sans budget');
});

test('#1114 A02: correction, retrait, zéro, budget facultatif et deux artisans distincts', () => {
  const result = summarizeArtisanLotBudgets([
    { lotId: 'a', artisanId: 'one', budget_millimes: 0 },
    { lotId: 'b', artisanId: 'one', budget_millimes: 8_500_000 },
    { lotId: 'c', artisanId: 'two', budget_millimes: undefined },
    { lotId: 'd', artisanId: null, budget_millimes: 1_000_000 },
  ]);
  assert.equal(result.artisans[0].budget.total, 8_500_000);
  assert.equal(result.artisans[0].budget.zero, 1);
  assert.equal(result.artisans[1].budget.state, 'none');
  assert.equal(result.unassigned.total, 1_000_000);
  assert.equal(result.project.total, 9_500_000);
  assert.equal(result.project.state, 'partial');
});

test('#1114 A02: refuse les versions contradictoires, montants invalides et débordements', () => {
  const lot = { lotId: 'a', artisanId: 'one', budget_millimes: 1000 };
  assert.throws(() => summarizeArtisanLotBudgets([lot, { ...lot, artisanId: 'other' }]), /Conflicting/);
  assert.throws(() => summarizeArtisanLotBudgets([lot, { ...lot, budget_millimes: 2000 }]), /Conflicting/);
  for (const invalid of [-1, 0.1, 'not-a-price', Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => summarizeArtisanLotBudgets([{ ...lot, budget_millimes: invalid }]), /Invalid lot budget/);
  }
  assert.throws(() => summarizeArtisanLotBudgets([
    { ...lot, budget_millimes: Number.MAX_SAFE_INTEGER }, { ...lot, lotId: 'b' },
  ]), /safe integer range/);
  assert.deepEqual(summarizeArtisanLotBudgets([]).artisans, []);
});

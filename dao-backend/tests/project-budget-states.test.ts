import test from 'node:test';
import assert from 'node:assert/strict';
import { describeLotBudgets, summarizeLotBudgets } from '../src/project-journey/budget.js';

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

import test from 'node:test';
import assert from 'node:assert/strict';
import { synthesisHeadline, todayHeadline, todayProofLabel } from '../src/project-journey/today.js';

test('#619 Aujourd’hui : accroche factuelle', () => {
  assert.match(todayHeadline({ global_percent: 0, lots_total: 0, lots_running: 0, lots_done: 0, decisions_pending: 0 }), /Aucun lot attribué/);
  assert.equal(todayHeadline({ global_percent: 63, lots_total: 5, lots_running: 3, lots_done: 0, decisions_pending: 3 }),
    'Avancement global à 63 %, 3 lots en cours sur 5. 3 décisions vous attendent.');
  assert.equal(todayHeadline({ global_percent: 100, lots_total: 2, lots_running: 0, lots_done: 2, decisions_pending: 1 }),
    'Avancement global à 100 %, tous les lots sont terminés. 1 décision vous attend.');
});

test('#619 Aujourd’hui : preuve provisoire', () => {
  assert.equal(todayProofLabel({ evidence_count: 0, status: 'not_started', percent: 0 }), null);
  assert.equal(todayProofLabel({ evidence_count: 0, status: 'in_progress', percent: 30 }), 'Déclaré');
  assert.equal(todayProofLabel({ evidence_count: 2, status: 'in_progress', percent: 30 }), 'Justificatif joint');
});

test('synthesisHeadline ajoute le retard maximal seulement s’il est lu et positif', () => {
  const t = { global_percent: 63, lots_total: 5, lots_running: 3, lots_done: 0, decisions_pending: 3 };
  assert.equal(synthesisHeadline(t, 6), 'Avancement global à 63 %, 3 lots en cours sur 5, avec 6 jours de retard. 3 décisions vous attendent.');
  assert.equal(synthesisHeadline(t, 0), todayHeadline(t));
  assert.equal(synthesisHeadline(t, null), todayHeadline(t));
  assert.equal(synthesisHeadline({ ...t, decisions_pending: 0 }, 1), 'Avancement global à 63 %, 3 lots en cours sur 5, avec 1 jour de retard.');
});

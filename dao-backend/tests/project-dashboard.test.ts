import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateDashboard, projectProofLabel, weightedPercent } from '../src/project-journey/dashboard.js';
import { balanceParts } from '../src/project-journey/balance.js';
import { shownPercent, type ProjectToday, type TodayLot } from '../src/project-journey/today.js';

const lot = (id: string, agreed: number, percent: number): TodayLot => ({ award_item_id: id, request_id: id, title: `Lot ${id}`, contractor_name: 'X', agreed_millimes: agreed, percent, status: percent >= 100 ? 'completed' : percent > 0 ? 'in_progress' : 'not_started', progress_at: null, evidence_count: 0 });
const today = (id: string, lots: TodayLot[], dec = 0, proofs: ProjectToday['latest_proofs'] = []): ProjectToday => ({
  project_id: id, global_percent: weightedPercent(lots), weighted_by: 'agreed_millimes', lots_total: lots.length,
  lots_running: lots.filter(l => l.status === 'in_progress').length, lots_done: lots.filter(l => l.status === 'completed').length, decisions_pending: dec, lots, latest_proofs: proofs });

test('#619 tableau de bord : moyenne pondérée par les montants, un gros lot pèse plus', () => {
  assert.equal(weightedPercent([{ agreed_millimes: 90000, percent: 100 }, { agreed_millimes: 10000, percent: 0 }]), 90);
  assert.equal(weightedPercent([]), 0);
  assert.equal(weightedPercent([{ agreed_millimes: 0, percent: 40 }, { agreed_millimes: 0, percent: 60 }]), 50);
});

test('#619 tableau de bord : agrégation, compteurs et accroche sans retard inventé', () => {
  const a = today('a', [lot('1', 60000, 50), lot('2', 40000, 0)], 2);
  const b = today('b', [lot('3', 100000, 100)], 1);
  const out = aggregateDashboard([{ projectId: 'a', title: 'Villa', today: a, maxDelayDays: 6 }, { projectId: 'b', title: 'École', today: b, maxDelayDays: 0 }]);
  assert.equal(out.projects, 2); assert.equal(out.percent, 65); assert.equal(out.lotsRunning, 1); assert.equal(out.lotsDone, 1); assert.equal(out.decisions, 3);
  assert.equal(out.maxDelayDays, 6); assert.equal(out.delayProject, 'Villa'); assert.equal(out.delayKnown, true);
  assert.equal(out.headline, '2 chantiers suivis à 65 % d’avancement moyen pondéré par les montants. Retard maximal connu : 6 jours (Villa), sur 2 chantiers vérifiés sur 2. 3 décisions vous attendent.');
});

test('#619 tableau de bord : retard inconnu n\'est pas zéro, chantier sans lot ignoré', () => {
  const a = today('a', [lot('1', 1000, 10)]);
  const empty = today('e', []);
  const out = aggregateDashboard([{ projectId: 'a', title: 'Villa', today: a, maxDelayDays: null }, { projectId: 'e', title: 'Brouillon', today: empty, maxDelayDays: null }]);
  assert.equal(out.projects, 1); assert.equal(out.maxDelayDays, null); assert.equal(out.delayKnown, false); assert.deepEqual(out.delayCoverage, { knownProjects: 0, totalProjects: 1 });
  assert.doesNotMatch(out.headline, /retard/);
  assert.equal(aggregateDashboard([]).projects, 0); assert.deepEqual(aggregateDashboard([]).delayCoverage, { knownProjects: 0, totalProjects: 0 });
});

test('#619 tableau de bord : dernières preuves, les plus récentes d\'abord, limitées', () => {
  const p = (d: string, doc: string) => ({ created_at: d, document_id: doc, name: doc, mime_type: 'image/jpeg', award_item_id: '1' });
  const a = today('a', [lot('1', 1000, 10)], 0, [p('2026-12-01T00:00:00Z', 'x'), p('2026-12-03T00:00:00Z', 'z')]);
  const b = today('b', [lot('2', 1000, 10)], 0, [p('2026-12-02T00:00:00Z', 'y'), p('2026-11-01T00:00:00Z', 'w')]);
  const out = aggregateDashboard([{ projectId: 'a', title: 'A', today: a, maxDelayDays: 0 }, { projectId: 'b', title: 'B', today: b, maxDelayDays: 0 }], 3);
  assert.deepEqual(out.proofs.map(x => x.document_id), ['z', 'y', 'x']);
});

test('#619 tableau de bord : niveau de preuve du chantier = le plus fort de ses lots, null tant que rien n’a démarré', () => {
  const l = (percent: number, evidence_count: number) => ({ ...lot('x', 1000, percent), evidence_count });
  assert.equal(projectProofLabel([l(0, 0), l(0, 0)]), null);
  assert.equal(projectProofLabel([l(0, 0), l(30, 0)]), 'Déclaré');
  assert.equal(projectProofLabel([l(30, 0), l(10, 2)]), 'Justificatif joint');
  const out = aggregateDashboard([{ projectId: 'a', title: 'A', projectType: 'renovation', today: today('a', [l(30, 0)]), maxDelayDays: 0 }]);
  assert.equal(out.rows[0].proof, 'Déclaré'); assert.equal(out.rows[0].projectType, 'renovation');
});

test('#992 décisions : la file complète remplace le compteur de la synthèse, un échec de lecture reste inconnu', () => {
  const a = today('a', [lot('1', 1000, 10)], 0);
  const read = (decisions?: number | null) => aggregateDashboard([{ projectId: 'a', title: 'Villa', today: a, maxDelayDays: 0, decisions }, { projectId: 'b', title: 'École', today: today('b', [lot('2', 1000, 0)], 0), maxDelayDays: 0, decisions: 0 }]);
  assert.equal(read(1).decisions, 1); assert.match(read(1).headline, /1 décision vous attend\.$/);
  assert.equal(read(0).decisions, 0);
  assert.equal(read(null).decisions, null); assert.doesNotMatch(read(null).headline, /décision/);
});

test('#992 avancement : 100 % seulement quand tous les lots sont terminés', () => {
  const villa = today('a', [lot('1', 200_000_000, 100)]), gate = today('b', [lot('2', 900_000, 0)]);
  const out = aggregateDashboard([{ projectId: 'a', title: 'Villa', today: villa, maxDelayDays: 0 }, { projectId: 'b', title: 'Portail', today: gate, maxDelayDays: 0 }]);
  assert.equal(out.percent, 99); assert.deepEqual(out.rows.map(row => row.percent), [100, 0]);
  assert.equal(shownPercent(100, [lot('1', 1, 100), lot('2', 1, 99)]), 99); assert.equal(shownPercent(100, [lot('1', 1, 100)]), 100); assert.equal(shownPercent(42, [lot('1', 1, 0)]), 42);
});

test('#992 solde : un trop versé ne cache jamais un reste à payer', () => {
  assert.deepEqual(balanceParts(['-1000000', '1000000']), { remainingMillimes: '1000000', overpaidMillimes: '1000000', netMillimes: '0' });
  assert.deepEqual(balanceParts(['0', '2500']), { remainingMillimes: '2500', overpaidMillimes: '0', netMillimes: '2500' });
  assert.equal(balanceParts(['1000', null]), null); assert.equal(balanceParts([]), null);
});


test('#979 D12 : un retard connu affiche son dénominateur quand un autre chantier est illisible', () => {
  const a = today('a', [lot('1', 1000, 10)]), b = today('b', [lot('2', 1000, 0)]);
  const out = aggregateDashboard([{ projectId: 'a', title: 'Villa', today: a, maxDelayDays: 5 }, { projectId: 'b', title: 'École', today: b, maxDelayDays: null }]);
  assert.equal(out.maxDelayDays, 5); assert.deepEqual(out.delayCoverage, { knownProjects: 1, totalProjects: 2 });
  assert.match(out.headline, /Retard maximal connu : 5 jours \(Villa\), sur 1 chantier vérifié sur 2\./);
});

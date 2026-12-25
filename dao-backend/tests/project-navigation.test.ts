import test from 'node:test';
import assert from 'node:assert/strict';
import { adjacentPrimaryTab, closedProjectTabs, foldedProjectTabs, mobileBarTabs, isPrimaryProjectTab, PRIMARY_PROJECT_TABS, PROJECT_TABS, projectTabSlug, resolveProjectTab, SECONDARY_PROJECT_TABS } from '../src/project-journey/navigation.js';

test('#619 C1 : six entrées principales dans l’ordre validé, quatre entrées secondaires', () => {
  assert.deepEqual(PRIMARY_PROJECT_TABS.map(tab => tab.label), ['Aujourd’hui', 'Décisions', 'Travaux', 'Planning', 'Budget', 'Preuves']);
  assert.deepEqual(SECONDARY_PROJECT_TABS.map(tab => tab.label), ['Équipe', 'Documents', 'Historique', 'Consultation']);
  assert.equal(new Set(PROJECT_TABS.map(tab => tab.slug)).size, PROJECT_TABS.length);
});

test('#619 C1 : chaque ancien lien ?tab= ouvre toujours une entrée', () => {
  assert.equal(resolveProjectTab('overview'), 'today');
  assert.equal(resolveProjectTab('lots'), 'works');
  assert.equal(resolveProjectTab('tracking'), 'planning');
  assert.equal(resolveProjectTab('dao'), 'consultation');
  assert.equal(resolveProjectTab('team'), 'team');
  assert.equal(resolveProjectTab('documents'), 'documents');
  assert.equal(resolveProjectTab('history'), 'history');
});

test('#619 C1 : nouveaux slugs, identifiants internes, casse ; valeurs inconnues refusées', () => {
  for (const tab of PROJECT_TABS) {
    assert.equal(resolveProjectTab(tab.slug), tab.id);
    assert.equal(resolveProjectTab(tab.id), tab.id);
    assert.equal(projectTabSlug(tab.id), tab.slug);
  }
  assert.equal(resolveProjectTab('TRAVAUX'), 'works');
  assert.equal(resolveProjectTab(' budget '), 'budget');
  for (const value of [null, undefined, '', 'admin', 'constructor', '__proto__', 'toString']) assert.equal(resolveProjectTab(value as string | null | undefined), null);
});

test('#619 C1 : le balayage ne parcourt que les entrées principales', () => {
  assert.equal(adjacentPrimaryTab('today', 1), 'decisions');
  assert.equal(adjacentPrimaryTab('today', -1), null);
  assert.equal(adjacentPrimaryTab('proofs', 1), null);
  assert.equal(adjacentPrimaryTab('team', 1), null);
  assert.equal(isPrimaryProjectTab('budget'), true);
  assert.equal(isPrimaryProjectTab('consultation'), false);
});

test('#915 : une entreprise sans lot attribué ne voit ni Planning ni Preuves, et le balayage les saute', () => {
  const invited = { isClient: false, canPrepare: false, isContractor: true, followupRefused: true };
  assert.deepEqual(closedProjectTabs(invited), ['planning', 'proofs']);
  // Lot attribué, serveur lent, Client, préparateur du chantier ou personnel : rien n'est masqué.
  assert.deepEqual(closedProjectTabs({ ...invited, followupRefused: false }), []);
  assert.deepEqual(closedProjectTabs({ ...invited, isClient: true }), []);
  assert.deepEqual(closedProjectTabs({ ...invited, canPrepare: true }), []);
  assert.deepEqual(closedProjectTabs({ ...invited, isContractor: false }), []);
  assert.equal(adjacentPrimaryTab('works', 1, closedProjectTabs(invited)), 'budget');
  assert.equal(adjacentPrimaryTab('budget', 1, closedProjectTabs(invited)), null);
});

test('menu simple : quatre entrées au départ, les autres quand elles servent, jamais retirées', () => {
  const at = (state: Partial<Parameters<typeof foldedProjectTabs>[0]>) => {
    const folded = foldedProjectTabs({ started: false, pendingDecisions: false, submitted: false, ...state });
    return PROJECT_TABS.map(tab => tab.id).filter(id => !folded.includes(id));
  };
  assert.deepEqual(at({}), ['today', 'works', 'team', 'documents']);
  assert.deepEqual(at({ submitted: true, pendingDecisions: true }), ['today', 'decisions', 'works', 'team', 'documents', 'consultation']);
  assert.equal(at({ started: true }).length, PROJECT_TABS.length);
  assert.deepEqual(mobileBarTabs(foldedProjectTabs({ started: false, pendingDecisions: false, submitted: false })), ['today', 'works', 'documents', 'team']);
  assert.deepEqual(mobileBarTabs([]), ['today', 'decisions', 'works', 'planning']);
  assert.deepEqual(mobileBarTabs(['planning', 'proofs']), ['today', 'decisions', 'works', 'documents']);
});

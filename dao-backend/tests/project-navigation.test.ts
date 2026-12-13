import test from 'node:test';
import assert from 'node:assert/strict';
import { adjacentPrimaryTab, isPrimaryProjectTab, PRIMARY_PROJECT_TABS, PROJECT_TABS, projectTabSlug, resolveProjectTab, SECONDARY_PROJECT_TABS } from '../src/project-journey/navigation.js';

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

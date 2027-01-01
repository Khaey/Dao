import test from 'node:test';
import assert from 'node:assert/strict';
import { PROJECT_TABS } from '../src/project-journey/navigation.js';
import { PROJECT_HERO, defaultProjectPhoto, heroTabLabel } from '../src/project-journey/hero.js';
import { buildBreadcrumb, screenName } from '../src/project-journey/breadcrumb.js';

const ID = '0f0e0d0c-0b0a-4908-8706-050403020100';

test('chaque entrée du chantier a un bandeau, sans promesse d’effet juridique ou financier', () => {
  for (const tab of PROJECT_TABS) {
    const copy = PROJECT_HERO[tab.id]; assert.ok(copy, tab.id); assert.ok(copy.subtitle.length > 10);
    assert.ok(!/paiement (est|sera)|facturé|signé automatiquement/i.test(copy.subtitle), tab.id);
  }
  assert.equal(PROJECT_HERO.today.title, null);
  assert.equal(PROJECT_HERO.works.title, 'Ouvrages et quantités');
});

test('photo par défaut propre à chaque type, repli sur « autre »', () => {
  const photos = ['construction', 'renovation', 'repair', 'extension', 'other'].map(defaultProjectPhoto);
  assert.equal(new Set(photos).size, 5);
  assert.equal(defaultProjectPhoto('inconnu'), defaultProjectPhoto('other'));
  assert.equal(defaultProjectPhoto(null), defaultProjectPhoto('other'));
});

test('fil d’Ariane : chantier, entrée, écrans généraux, personnel D.A.O.', () => {
  assert.deepEqual(buildBreadcrumb(`/app/projects/${ID}`, 'budget', 'Villa R+1').map(c => c.label), ['Accueil', 'Villa R+1', 'Budget']);
  assert.deepEqual(buildBreadcrumb(`/app/projects/${ID}`, null, '').map(c => c.label), ['Accueil', 'Chantier', 'Synthèse']);
  assert.equal(buildBreadcrumb(`/app/projects/${ID}`, 'aujourdhui', 'X')[2].label, 'Synthèse');
  assert.deepEqual(buildBreadcrumb('/app', null, '').map(c => c.label), ['Accueil', 'Tableau de bord']);
  assert.deepEqual(buildBreadcrumb('/app/projects', null, '').map(c => c.label), ['Accueil', 'Mes chantiers']);
  assert.deepEqual(buildBreadcrumb('/app/dao/review', null, ''), []);
  assert.equal(screenName(`/app/projects/${ID}`, 'decisions'), 'Décisions');
  assert.equal(screenName('/app/settings', null), 'Paramètres');
  assert.equal(heroTabLabel('today'), 'Synthèse');
});

 test('métrés natifs : entrée Travaux et fil d’Ariane selon la vue', () => {
  const path = `/app/projects/${ID}/metres`;
  assert.deepEqual(buildBreadcrumb(path, null, 'Villa', true).map(c => c.label), ['Accueil', 'Villa', 'Travaux', 'Métré sur plan']);
  assert.equal(buildBreadcrumb(path, null, 'Villa')[3].label, 'Quantités (métrés)');
  assert.equal(screenName(path, null), 'Travaux');
  assert.equal(screenName(`/app/projects/${ID}/ouvrages`, null), 'Travaux');
});

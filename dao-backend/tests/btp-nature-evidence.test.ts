import test from 'node:test';
import assert from 'node:assert/strict';
import { publishedNatureCovered, publishedNatureIntersection } from '../src/btp-reference/nature-evidence.js';
import { mapDaoCatalog } from '../src/assistant/referential/daoReferential.js';
import { guidedFixture } from './fixtures/btp-guided-fixture.js';

test('#614 nature evidence is the intersection of lot, sub-lot and work, not the building usage', () => {
  const construction = ['construction','renovation'] as const;
  const renovation = ['renovation'] as const;
  const works = ['construction','renovation','repair'] as const;
  assert.equal(publishedNatureCovered('construction', [...construction], [...renovation], [...works]), false);
  assert.equal(publishedNatureCovered('renovation', [...construction], [...renovation], [...works]), true);
  assert.deepEqual(publishedNatureIntersection([...construction],[...renovation],[...works]), ['renovation']);
  assert.equal(publishedNatureCovered('repair', [...construction], [...renovation], [...works]), false);
});

test('#614 assistant adapter never upgrades a published work to a nature denied by its ancestors', () => {
  const fixture = guidedFixture();
  const sub = fixture.lots[0].subLots[0];
  sub.projectTypes = ['construction'];
  const mapped = mapDaoCatalog(fixture, new Map([['test-trade','painting']]));
  const demolition = mapped.items.find(x => x.code === 'test_demolition');
  assert.equal(demolition, undefined);
  const paint = mapped.items.find(x => x.code === 'test_paint');
  assert.deepEqual(paint?.applicability.map(a => a.projectKind), ['construction']);
  const lot = mapped.items.find(x => x.code === 'test_lot_finishes');
  assert.ok(lot?.applicability.some(a => a.projectKind === 'renovation'));
  const subNode = mapped.items.find(x => x.code === 'test_sub_surfaces');
  assert.deepEqual(subNode?.applicability.map(a => a.projectKind), ['construction']);
  assert.equal(mapped.completeness, 'partial');
});

test('#614 fixtures document no building usage applicability, no implied quantities or prices', () => {
  const fixture = guidedFixture();
  const mapped = mapDaoCatalog(fixture, new Map());
  assert.equal(mapped.items.filter(i => i.kind === 'work').length, 4);
  for (const work of mapped.items.filter(i => i.kind === 'work')) {
    assert.equal(work.provenance.version, fixture.catalogVersion!.code);
    assert.ok(work.unit);
    assert.equal(work.status, 'published');
  }
  assert.equal('price' in mapped, false);
});

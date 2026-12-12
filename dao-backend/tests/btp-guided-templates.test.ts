import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGuidedCatalog, suggestGuidedWorks } from '../src/btp-reference/guided-selection.js';
import { consultGuidedBuildingTemplate, guidedBuildingTemplates } from '../src/btp-reference/guided-templates.js';
import { guidedFixture } from './fixtures/btp-guided-fixture.js';

const flatten = (groups: ReturnType<typeof consultGuidedBuildingTemplate>['groups']) => groups.flatMap(l => l.subLots.flatMap(s => s.works));

test('#614 building contexts preserve published identity and explicit nature evidence', () => {
  const catalog = buildGuidedCatalog(guidedFixture(), { kind: 'published_active' });
  for (const template of guidedBuildingTemplates) {
    const result = consultGuidedBuildingTemplate(catalog, template.id);
    const original = suggestGuidedWorks(catalog, { usage: template.usage, nature: template.nature });
    assert.deepEqual(result.groups, original.groups);
    assert.deepEqual(result.catalogVersion, catalog.catalogVersion);
    assert.equal(result.qualification.usage, 'not_documented');
    assert.equal(result.qualification.selection, 'explicit_confirmation_required');
    for (const work of flatten(result.groups)) {
      assert.equal(work.relevance.status, 'to_confirm');
      assert.equal(work.relevance.usage, 'not_documented');
      assert.equal(work.catalogVersion.id, catalog.catalogVersion!.id);
      assert.ok(work.sourceRef);
      assert.ok(work.unit.code);
    }
    assert.ok(!/"(quantity|price|duration|selected)":/.test(JSON.stringify(result)));
  }
  assert.deepEqual(flatten(consultGuidedBuildingTemplate(catalog, 'house_construction').groups).map(w => w.workId),
    flatten(consultGuidedBuildingTemplate(catalog, 'apartment_construction').groups).map(w => w.workId));
});

test('#614 no publication, historical catalog and invalid template fail closed', () => {
  const empty = guidedFixture(); empty.catalogVersion = null; empty.lots = []; empty.rules = []; empty.dependencies = []; empty.measurementTemplates = [];
  const unavailable = consultGuidedBuildingTemplate(buildGuidedCatalog(empty, { kind: 'published_active' }), 'house_construction');
  assert.equal(unavailable.state, 'no_catalog'); assert.deepEqual(unavailable.groups, []);
  const historical = buildGuidedCatalog(guidedFixture(), { kind: 'historical' });
  assert.deepEqual(consultGuidedBuildingTemplate(historical, 'house_construction').groups, []);
  assert.throws(() => consultGuidedBuildingTemplate(historical, 'unknown' as never), RangeError);
});

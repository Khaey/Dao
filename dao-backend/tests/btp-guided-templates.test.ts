import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGuidedCatalog, suggestGuidedWorks } from '../src/btp-reference/guided-selection.js';
import { consultGuidedBuildingTemplate, guidedBuildingTemplates, guidedProfileProposal } from '../src/btp-reference/guided-templates.js';
import { PROJECT_USAGES, PROJECT_SCALES } from '../src/project-profile/contract.js';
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

test('#614 apartment project boundary is explicit and never filters work without usage evidence', () => {
  const catalog = buildGuidedCatalog(guidedFixture(), { kind: 'published_active' });
  const id = 'apartment_construction';
  const unknown = consultGuidedBuildingTemplate(catalog, id);
  const building = consultGuidedBuildingTemplate(catalog, id, { scope: 'whole_building' });
  const dwelling = consultGuidedBuildingTemplate(catalog, id, { scope: 'unit_in_existing_building' });
  assert.equal(unknown.qualification.scope, 'unspecified');
  assert.equal(unknown.qualification.scopeSource, 'not_provided');
  assert.equal(dwelling.qualification.scopeSource, 'caller_reported');
  assert.deepEqual(building.groups, dwelling.groups);
  assert.deepEqual(unknown.groups, dwelling.groups);
  assert.ok(flatten(dwelling.groups).every(work => work.relevance.usage === 'not_documented'));
  assert.throws(() => consultGuidedBuildingTemplate(catalog, 'house_construction', { scope: 'unit_in_existing_building' }), RangeError);
  assert.throws(() => consultGuidedBuildingTemplate(catalog, id, { scope: 'unknown' as never }), RangeError);
  assert.throws(() => consultGuidedBuildingTemplate(catalog, id, { scope: 'whole_building', selected: true } as never), RangeError);
});

test('#614 S4 single authoritative project usage dictionary and consultative four templates', () => {
  const catalog=buildGuidedCatalog(guidedFixture(),{kind:'published_active'});
  const codes=new Set(PROJECT_USAGES.map(u=>u.code));
  assert.ok(codes.has('housing_individual') && codes.has('housing_collective'));
  assert.ok(PROJECT_SCALES.some(s=>s.code==='unspecified'));
  assert.deepEqual(guidedBuildingTemplates.map(t=>t.id),[
    'house_construction','house_renovation','apartment_construction','apartment_renovation',
  ]);
  for(const t of guidedBuildingTemplates){
    const result=consultGuidedBuildingTemplate(catalog,t.id);
    assert.deepEqual(result.profile,guidedProfileProposal(t.usage));
    assert.equal(result.profile.usageCode,'unspecified','Template alone cannot confirm building usage');
    assert.equal(result.profile.scaleCode,'unspecified','Template alone cannot infer scope');
    assert.equal(result.profile.confirmation,'explicit_client_required');
    assert.ok(codes.has(result.profile.suggestedUsageCode));
    assert.equal(result.catalogVersion?.id,catalog.catalogVersion?.id);
    assert.equal(result.qualification.usage,'not_documented');
    assert.ok(!JSON.stringify(result.profile).match(/selected|quantity|price|duration/));
  }
  assert.equal(consultGuidedBuildingTemplate(catalog,'house_construction').profile.suggestedUsageCode,'housing_individual');
  assert.equal(consultGuidedBuildingTemplate(catalog,'apartment_construction').profile.suggestedUsageCode,'unspecified',
    'Apartment alone does not establish housing_collective');
});

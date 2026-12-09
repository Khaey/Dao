import assert from 'node:assert/strict';
import { suggestGuidedWorks, type GuidedCatalog, type GuidedQuery } from '../../src/btp-reference/guided-selection.js';

// These are deliberately scoped human searches, not a classifier of project descriptions.
export function qualifyPublishedWorks(catalog: GuidedCatalog) {
  function search(query: GuidedQuery) {
    const groups = suggestGuidedWorks(catalog, query).groups;
    return groups.flatMap(({ lot, subLots }) => subLots.flatMap(({ subLot, works }) => {
      for (const work of works) {
        assert.equal(work.path.lot.id, lot.id);
        assert.equal(work.path.subLot.id, subLot.id);
        assert.equal(work.catalogVersion.id, catalog.catalogVersion?.id);
        assert.ok(work.workId && work.sourceRef && work.unit.code);
        assert.equal(work.relevance.usage, 'not_documented');
      }
      return works;
    }));
  }
  const villa = (text: string) => search({ usage: 'house', nature: 'construction', text });
  const bath = (text: string) => search({ usage: 'apartment', nature: 'renovation', text });
  const leak = (text: string) => search({ usage: 'free', nature: 'repair', text });
  const codes = (works: ReturnType<typeof search>) => works.map(w => w.code);
  assert.deepEqual(codes(villa('ITE')), ['btp_work_external_insulation']);
  const [foundation] = villa('fondations');
  assert.equal(foundation.measurement.status, 'no_model');
  assert.equal(foundation.professional.status, 'study_required');
  assert.deepEqual(codes(bath('salle de bains')), ['btp_work_bathroom_equipment']);
  const [tile] = bath('faïence');
  assert.equal(tile.unit.code, 'm2');
  assert.ok(tile.models.some(m => m.dimensions.some(d => d.required && d.name === 'surface_area_m2' && d.unitCode === 'm2')));
  for (const text of ['تسرب', '???', 'fuite sur canalisation']) assert.deepEqual(codes(leak(text)), []);
  assert.deepEqual(codes(leak('canalisation')), ['btp_work_verified_pipe_route']);
  const [pipe] = leak('canalisation');
  assert.equal(pipe.professional.status, 'confirmation_required');
  assert.deepEqual(pipe.models[0].dimensions, [{ name: 'verified_route_length_m', unitCode: 'm', required: true }]);
  assert.equal(pipe.measurement.status, 'dimensions_required');
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateNativeForecast, type NativePlanningNode } from '../src/native-tracking/planning.js';
import { projectNativeForecast } from '../src/native-tracking/forecast.js';

const node = (id: string, start: string | null, end: string | null, durationDays: number | null = null): NativePlanningNode => ({
  id, requestId: 'request-1', title: id, baselineStart: start, baselineEnd: end,
  durationDays, observedStart: null, observedEnd: null,
});

test('native CPM computes dates, float and critical path for a linked awarded-lot graph', () => {
  const result = calculateNativeForecast([
    node('a', '2026-01-01', '2026-01-02'),
    node('b', null, null, 2),
    node('c', '2026-01-01', '2026-01-03'),
  ], [{ id: 'ab', from: 'a', to: 'b', state: 'effective', relation: 'FS', lagDays: 0 }]);
  assert.equal(result.state, 'ready');
  assert.equal(result.nodes.find(item => item.id === 'b')?.projectedStart, '2026-01-03');
  assert.equal(result.nodes.find(item => item.id === 'b')?.projectedEnd, '2026-01-04');
  assert.equal(result.nodes.find(item => item.id === 'c')?.totalFloatDays, 1);
  assert.deepEqual(result.criticalPathIds, ['a', 'b']);
});

test('native CPM returns incomplete instead of inventing dates and propagates missing predecessors', () => {
  const result = calculateNativeForecast([node('a', null, null, 2), node('b', '2026-01-01', '2026-01-02')], [
    { id: 'ab', from: 'a', to: 'b', state: 'effective', relation: 'FS', lagDays: 0 },
  ]);
  assert.equal(result.state, 'incomplete');
  assert.deepEqual(result.incompleteNodeIds, ['a', 'b']);
  assert.equal(result.nodes.every(item => item.projectedStart === null), true);
});

test('native CPM reports cycles and unsupported effective relations explicitly', () => {
  const nodes = [node('a', '2026-01-01', '2026-01-01'), node('b', '2026-01-02', '2026-01-02')];
  const cycle = calculateNativeForecast(nodes, [
    { id: 'ab', from: 'a', to: 'b', state: 'effective', relation: 'FS', lagDays: 0 },
    { id: 'ba', from: 'b', to: 'a', state: 'effective', relation: 'FS', lagDays: 0 },
  ]);
  assert.equal(cycle.state, 'cycle');
  const unsupported = calculateNativeForecast(nodes, [
    { id: 'ab', from: 'a', to: 'b', state: 'effective', relation: 'SS', lagDays: 0 },
  ]);
  assert.equal(unsupported.state, 'unsupported');
  assert.deepEqual(unsupported.unsupportedDependencyIds, ['ab']);
});

test('native project forecast resolves cross-lot dependency aliases across the full project graph', () => {
  const lot = (requestId: string, start: string, durationDays: number, dependencies: any[] = []) => ({
    requestId, title: requestId, dates: {
      agreed: { start, durationDays }, plan: null, proposed: null, observed: null,
    }, executionSubLots: [], dependencies,
  });
  const page: any = {
    lots: [
      lot('request-a', '2026-03-01', 2, [{ id: 'edge', from: 'lot:request-a', to: 'lot:request-b', state: 'effective', relation: 'FS', lagDays: 0 }]),
      lot('request-b', '2026-03-01', 1),
    ],
    activities: { items: [] },
  };
  const forecast = projectNativeForecast([page]);
  assert.equal(forecast.state, 'ready');
  assert.equal(forecast.nodes.find(item => item.requestId === 'request-b')?.projectedStart, '2026-03-03');
  assert.deepEqual(forecast.criticalPathIds, ['lot:request-a', 'lot:request-b']);
});


test('project-level resolved lot-to-activity edge wins over unresolved lot projection of the same link', () => {
  const page: any = {
    dependencies: [{
      id: 'mixed-edge', from: 'lot:request-a', to: 'activity:step-1',
      state: 'effective', relation: 'FS', lagDays: 0, source: 'manual',
    }],
    lots: [{
      requestId: 'request-a', title: 'Lot A',
      dates: { agreed: { start: '2026-03-01', durationDays: 2 }, plan: null, proposed: null, observed: null },
      executionSubLots: [],
      // project_plan_data can return this degraded duplicate; it must not overwrite the project edge.
      dependencies: [{
        id: 'mixed-edge', from: 'lot:request-a', to: null,
        state: 'unresolved', relation: 'FS', lagDays: 0,
      }],
    }],
    activities: { items: [{
      id: 'step-1', requestId: 'request-a', title: 'Étape A', active: true,
      plannedDates: { start: '2026-03-01', end: null, durationDays: 1 },
      execution: null,
    }] },
  };
  const forecast = projectNativeForecast([page]);
  assert.equal(forecast.state, 'ready');
  assert.deepEqual(forecast.unresolvedDependencyIds, []);
  assert.equal(forecast.nodes.find(item => item.id === 'activity:step-1')?.projectedStart, '2026-03-03');
  assert.deepEqual(forecast.criticalPathIds, ['lot:request-a', 'activity:step-1']);
});

test('lot-only unresolved dependency still marks project forecast incomplete', () => {
  const page: any = {
    dependencies: [],
    lots: [{
      requestId: 'request-a', title: 'Lot A',
      dates: { agreed: { start: '2026-03-01', durationDays: 2 }, plan: null, proposed: null, observed: null },
      executionSubLots: [],
      dependencies: [{ id: 'unresolved-edge', from: 'lot:request-a', to: null, state: 'unresolved', relation: 'FS', lagDays: 0 }],
    }],
    activities: { items: [] },
  };
  const forecast = projectNativeForecast([page]);
  assert.equal(forecast.state, 'incomplete');
  assert.deepEqual(forecast.unresolvedDependencyIds, ['unresolved-edge']);
});

test('native CPM separates cycle members from activities blocked downstream', () => {
  const nodes = ['a', 'b', 'c', 'd'].map(id => node(id, '2026-01-01', '2026-01-01'));
  const links = [
    { id: 'ab', from: 'a', to: 'b', state: 'effective' as const, relation: 'FS', lagDays: 0 },
    { id: 'ba', from: 'b', to: 'a', state: 'effective' as const, relation: 'FS', lagDays: 0 },
    { id: 'bc', from: 'b', to: 'c', state: 'effective' as const, relation: 'FS', lagDays: 0 },
  ];
  const result = calculateNativeForecast(nodes, links);
  assert.deepEqual(result.cycleNodeIds, ['a', 'b']);
  assert.deepEqual(result.cycleBlockedNodeIds, ['c']);
  assert.equal(result.cycleBlockedNodeIds.includes('d'), false);
});

test('native CPM cycle classification matches reachability for all 4,096 four-node graphs', () => {
  const ids = ['a', 'b', 'c', 'd'];
  const pairs = ids.flatMap(from => ids.filter(to => to !== from).map(to => ({ from, to })));
  const nodes = ids.map(id => node(id, '2026-01-01', '2026-01-01'));
  for (let mask = 0; mask < 4096; mask++) {
    const edges = pairs.filter((_, bit) => mask & (1 << bit));
    const reach = new Map(ids.map(id => [id, new Set<string>()]));
    for (const edge of edges) reach.get(edge.from)!.add(edge.to);
    for (const via of ids) for (const from of ids) if (reach.get(from)!.has(via)) for (const to of reach.get(via)!) reach.get(from)!.add(to);
    const cycle = ids.filter(id => reach.get(id)!.has(id));
    const blocked = ids.filter(id => !cycle.includes(id) && cycle.some(member => reach.get(member)!.has(id)));
    const result = calculateNativeForecast(nodes, edges.map((edge, index) => ({ id: String(index), ...edge, state: 'effective' as const, relation: 'FS', lagDays: 0 })));
    assert.deepEqual(result.cycleNodeIds, cycle, `cycle members for mask ${mask}`);
    assert.deepEqual(result.cycleBlockedNodeIds, blocked, `downstream nodes for mask ${mask}`);
  }
});

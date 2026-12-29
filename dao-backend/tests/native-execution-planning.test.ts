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

test('#979 only real loop members are reported, on every four-task graph', () => {
  const ids = ['a', 'b', 'c', 'd'];
  const pairs = ids.flatMap(from => ids.filter(to => to !== from).map(to => [from, to] as const));
  const nodes = ids.map(id => node(id, '2026-01-01', '2026-01-01'));
  for (let mask = 0; mask < 4096; mask++) {
    const edges = pairs.filter((_, bit) => mask & (1 << bit));
    const reach = new Set(edges.map(([from, to]) => from + to));
    for (const k of ids) for (const i of ids) for (const j of ids) if (reach.has(i + k) && reach.has(k + j)) reach.add(i + j);
    const expected = ids.filter(id => reach.has(id + id));
    const result = calculateNativeForecast(nodes, edges.map(([from, to]) => ({ id: from + to, from, to, state: 'effective', relation: 'FS', lagDays: 0 })));
    assert.deepEqual(result.cycleNodeIds, expected, `graph ${mask}`);
    const blocked = ids.filter(id => !expected.includes(id) && expected.some(source => reach.has(source + id)));
    assert.deepEqual(result.cycleBlockedNodeIds, blocked, `downstream graph ${mask}`);
    assert.equal(result.state === 'cycle', expected.length > 0);
  }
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

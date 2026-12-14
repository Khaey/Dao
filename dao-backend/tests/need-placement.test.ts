import test from 'node:test';
import assert from 'node:assert/strict';
import { planNeedPlacement } from '../src/work-import/need-placement.js';

const lots = [
  { requestId: 'r1', title: 'Plomberie', tradeId: 't-plomb', locked: false },
  { requestId: 'r2', title: 'Peinture', tradeId: 't-peint', locked: true },
];
const w = (workId: string, tradeId: string, lotLabel: string) => ({ workId, tradeId, lotLabel });

test('need placement: existing editable lot of the same trade is proposed, missing lot is created once', () => {
  const g = planNeedPlacement([w('a', 't-plomb', 'Plomberie'), w('b', 't-carr', 'Carrelage'), w('c', 't-carr', 'Carrelage')], lots);
  assert.deepEqual(g.map(x => [x.target.kind, x.target.title, x.workIds]), [['existing', 'Plomberie', ['a']], ['new', 'Carrelage', ['b', 'c']]]);
});

test('need placement: a locked lot is never proposed (a new lot is planned instead)', () => {
  const g = planNeedPlacement([w('p', 't-peint', 'Peinture')], lots);
  assert.equal(g[0].target.kind, 'new');
});

test('need placement: repair keeps a single lot, created by the first work when none exists', () => {
  const g = planNeedPlacement([w('a', 't-plomb', 'Plomberie'), w('b', 't-carr', 'Carrelage')], [], 'repair');
  assert.equal(g.length, 1); assert.deepEqual([g[0].target.kind, g[0].target.title, g[0].workIds], ['new', 'Plomberie', ['a', 'b']]);
  const h = planNeedPlacement([w('b', 't-carr', 'Carrelage')], lots, 'repair');
  assert.deepEqual([h[0].target.kind, h[0].target.title], ['existing', 'Plomberie']);
});

test('need placement: nothing selected plans nothing; duplicates are collapsed', () => {
  assert.deepEqual(planNeedPlacement([], lots), []);
  assert.deepEqual(planNeedPlacement([w('a', 't-plomb', 'P'), w('a', 't-plomb', 'P')], lots)[0].workIds, ['a']);
});

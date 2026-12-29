import test from 'node:test';
import assert from 'node:assert/strict';
import { tunisCalendarDay } from '../../dao-frontend/lib/tunis-calendar.js';

test('D.A.O. calendar day follows Africa/Tunis across UTC midnight', () => {
  assert.equal(tunisCalendarDay(new Date('2026-12-28T23:30:00.000Z')), '2026-12-29');
  assert.equal(tunisCalendarDay(new Date('2026-12-29T22:59:59.000Z')), '2026-12-29');
  assert.equal(tunisCalendarDay(new Date('2026-12-29T23:00:00.000Z')), '2026-12-30');
  assert.equal(tunisCalendarDay('2026-12-29'), '2026-12-29');
});

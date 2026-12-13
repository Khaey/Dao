import test from 'node:test';
import assert from 'node:assert/strict';
import { createScheduleDelaysHandler, normalizeDelayCauseCommand, scheduleDelayErrorMessage } from '../src/server/scheduleDelaysHandler.js';

const P = '0f9fd432-1111-4222-8333-444455556666';
const S = '2a2b3c4d-1111-4222-8333-444455556666';

test('delay cause command: closed list, strict shape, comment required for « autre »', () => {
  assert.deepEqual(normalizeDelayCauseCommand({ idempotencyKey: 'dc-key-0001', subjectKind: 'milestone_event', subjectId: S.toUpperCase(), cause: 'weather', comment: ' Pluies ' }),
    { key: 'dc-key-0001', input: { subjectKind: 'milestone_event', subjectId: S, cause: 'weather', comment: 'Pluies' } });
  for (const bad of [
    { idempotencyKey: 'dc-key-0001', subjectKind: 'milestone_event', subjectId: S, cause: 'moon' },
    { idempotencyKey: 'dc-key-0001', subjectKind: 'milestone_event', subjectId: S, cause: 'other' },
    { idempotencyKey: 'dc-key-0001', subjectKind: 'lot', subjectId: S, cause: 'weather' },
    { idempotencyKey: 'dc-key-0001', subjectKind: 'activity_revision', subjectId: S, cause: 'weather', penaltyMillimes: 1 },
    { idempotencyKey: 'short', subjectKind: 'activity_revision', subjectId: S, cause: 'weather' },
  ]) assert.equal(normalizeDelayCauseCommand(bad), null, JSON.stringify(bad));
  assert.equal(scheduleDelayErrorMessage({ code: '23514', hint: 'schedule_not_a_delay' }).code, 'NOT_A_DELAY');
  assert.equal(scheduleDelayErrorMessage({ code: 'XX000', message: 'secret' }).message.includes('secret'), false);
});

test('delay handler: JWT required, allowlisted RPCs, no-store', async () => {
  const calls: string[] = [];
  const db = { rpc: async (name: string) => { calls.push(name); return { data: { items: [] }, error: null }; } };
  const api = createScheduleDelaysHandler(db, async a => a === 'Bearer ok' ? { id: 'u' } : null);
  assert.equal((await api(new Request(`https://dao.test/x?project_id=${P}`))).status, 401);
  const ok = await api(new Request(`https://dao.test/x?project_id=${P}`, { headers: { authorization: 'Bearer ok' } }));
  assert.equal(ok.status, 200); assert.equal(ok.headers.get('cache-control'), 'private, no-store');
  assert.equal((await api(new Request(`https://dao.test/x?project_id=${P}&a=1`, { headers: { authorization: 'Bearer ok' } }))).status, 400);
  const post = await api(new Request('https://dao.test/x', { method: 'POST', headers: { authorization: 'Bearer ok' }, body: JSON.stringify({ idempotencyKey: 'dc-key-0002', subjectKind: 'activity_revision', subjectId: S, cause: 'previous_trade' }) }));
  assert.equal(post.status, 200);
  assert.deepEqual(calls, ['schedule_delays_v1', 'schedule_delay_cause_command_v1']);
  assert.equal((await api(new Request('https://dao.test/x', { method: 'DELETE', headers: { authorization: 'Bearer ok' } }))).status, 405);
});

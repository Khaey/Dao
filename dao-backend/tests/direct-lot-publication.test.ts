import test from 'node:test';
import assert from 'node:assert/strict';
import { DIRECT_LOT_PUBLICATION_MESSAGE, PublicationService } from '../src/services/PublicationService.js';

function fake(rows: { requests?: any[]; invitations?: any[]; error?: any }) {
  const calls: any[] = [];
  const db = {
    from(table: string) {
      const query: any = {
        select(columns: string) {
          calls.push({ table, columns });
          assert.doesNotMatch(columns, /email|phone|token|budget|price/);
          return query;
        },
        eq(key: string, value: string) { calls.push({ table, key, value }); return query; },
        gt(key: string, value: string) { calls.push({ table, key, value }); return query; },
        in(key: string, values: string[]) {
          calls.push({ table, key, values });
          return Promise.resolve({
            data: (table === 'project_requests' ? rows.requests : rows.invitations) ?? [],
            error: table === 'project_invitations' ? rows.error ?? null : null,
          });
        },
      };
      return query;
    },
    rpc(name: string, input: unknown) {
      calls.push({ name, input });
      return Promise.resolve({ data: { id: 'published' }, error: null });
    },
  };
  return { service: new PublicationService(db), calls };
}

const input = { project_id: 'p', visibility: 'public', request_ids: ['plumbing'] };
const directError = (error: any) => error.code === 'BAD_REQUEST' && error.message === DIRECT_LOT_PUBLICATION_MESSAGE;

test('#1114 A07: API refuses a selected attached lot without silently publishing a subset', async () => {
  const { service, calls } = fake({ requests: [{ id: 'direct', contractor_member_id: 'known' }, { id: 'plumbing', contractor_member_id: null }] });
  await assert.rejects(() => service.publish({ ...input, request_ids: ['direct', 'plumbing'] }), directError);
  assert.equal(calls.some(call => call.name === 'publish_project'), false);
});

test('#1114 A07: API refuses an active pending contractor invitation before attachment', async () => {
  const { service, calls } = fake({ requests: [{ id: 'direct', contractor_member_id: null }], invitations: [{ principal_request_id: 'direct' }] });
  await assert.rejects(() => service.publish({ ...input, request_ids: ['direct'] }), directError);
  assert.equal(calls.some(call => call.name === 'publish_project'), false);
  assert.ok(calls.some(call => call.key === 'expected_role' && call.value === 'contractor'));
  assert.ok(calls.some(call => call.key === 'status' && call.value === 'pending'));
  assert.ok(calls.some(call => call.key === 'expires_at'));
});

test('#1114 A08: only the explicitly selected unassigned lot goes to the existing publication RPC', async () => {
  const { service, calls } = fake({ requests: [{ id: 'plumbing', contractor_member_id: null }] });
  assert.equal((await service.publish(input)).id, 'published');
  assert.deepEqual(calls.filter(call => call.key === 'project_id').map(call => call.value), ['p', 'p']);
  assert.deepEqual(calls.filter(call => call.key === 'id' || call.key === 'principal_request_id').map(call => call.values), [['plumbing'], ['plumbing']]);
  assert.deepEqual(calls.at(-1), { name: 'publish_project', input: {
    p_project_id: 'p', p_visibility: 'public', p_request_ids: ['plumbing'],
    p_contractor_ids: null, p_submission_deadline: null,
  } });
});

test('#1114: API fails closed when invitation state cannot be read', async () => {
  const failure = { code: '42501', message: 'not available' };
  const { service, calls } = fake({ error: failure });
  await assert.rejects(() => service.publish(input), error => error === failure);
  assert.equal(calls.some(call => call.name === 'publish_project'), false);
});

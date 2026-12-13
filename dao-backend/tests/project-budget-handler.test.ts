import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectBudgetHandler } from '../src/server/projectBudgetHandler.js';
const P = '0f9fd432-1111-4222-8333-444455556666';
test('budget handler: JWT, GET only, strict query, 403 on RPC refusal, no-store', async () => {
  let mode: 'ok' | 'deny' = 'ok'; const calls: any[] = [];
  const db = { rpc: async (n: string, a: any) => { calls.push([n, a]); return mode === 'ok' ? { data: { lots: [] }, error: null } : { data: null, error: { code: '42501' } }; } };
  const api = createProjectBudgetHandler(db, async a => a === 'Bearer ok' ? { id: 'u' } : null);
  const req = (q: string, init: any = {}) => api(new Request(`https://dao.test/x${q}`, { headers: { authorization: 'Bearer ok' }, ...init }));
  assert.equal((await api(new Request(`https://dao.test/x?project_id=${P}`))).status, 401);
  const ok = await req(`?project_id=${P.toUpperCase()}`); assert.equal(ok.status, 200); assert.equal(ok.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(calls, [['project_budget_v1', { p_project_id: P }]]);
  assert.equal((await req(`?project_id=${P}&x=1`)).status, 400);
  assert.equal((await req(`?project_id=${P}`, { method: 'POST' })).status, 405);
  mode = 'deny'; assert.equal((await req(`?project_id=${P}`)).status, 403);
});

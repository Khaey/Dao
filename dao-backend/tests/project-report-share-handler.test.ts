import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectReportPublicHandler, createProjectReportShareHandler, normalizeReportShareCommand } from '../src/server/projectReportShareHandler.js';
const P = '0f9fd432-1111-4222-8333-444455556666';
const TOKEN = 'a'.repeat(64);
test('report share command: strict normalisation', () => {
  assert.deepEqual(normalizeReportShareCommand({ action: 'create', projectId: P.toUpperCase(), days: 7 }), { action: 'create', projectId: P, days: 7 });
  assert.equal(normalizeReportShareCommand({ action: 'create', projectId: P, days: 31 }), null);
  assert.equal(normalizeReportShareCommand({ action: 'create', projectId: P, extra: 1 }), null);
  assert.equal(normalizeReportShareCommand({ action: 'revoke', shareId: 'x' }), null);
  assert.equal(normalizeReportShareCommand({ action: 'drop', projectId: P }), null);
});
test('report share handler: JWT, POST only, error mapping', async () => {
  let err: any = null; const calls: any[] = [];
  const db = { rpc: async (n: string, a: any) => { calls.push([n, a]); return err ? { data: null, error: err } : { data: { token: TOKEN, shares: [] }, error: null }; } };
  const api = createProjectReportShareHandler(db, async a => a === 'Bearer ok' ? { id: 'u' } : null);
  const post = (body: unknown, method = 'POST') => api(new Request('https://dao.test/x', { method, headers: { authorization: 'Bearer ok' }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) }));
  assert.equal((await api(new Request('https://dao.test/x', { method: 'POST', body: '{}' }))).status, 401);
  assert.equal((await post({}, 'GET')).status, 405);
  assert.equal((await post({ action: 'create' })).status, 400);
  assert.equal((await post({ action: 'create', projectId: P })).status, 200);
  assert.deepEqual(calls, [['project_report_share_command_v1', { p_input: { action: 'create', projectId: P } }]]);
  err = { code: '42501' }; assert.equal((await post({ action: 'create', projectId: P })).status, 403);
  err = { code: '23514', hint: 'report_share_limit' }; assert.equal((await post({ action: 'create', projectId: P })).status, 409);
});
test('report public handler: token shape, one message for unknown links, no-store, noindex', async () => {
  let data: any = { title: 'x' }; const calls: any[] = [];
  const api = createProjectReportPublicHandler({ rpc: async (n: string, a: any) => { calls.push([n, a]); return { data, error: null }; } });
  const get = (q: string, method = 'GET') => api(new Request(`https://dao.test/x${q}`, { method }));
  assert.equal((await get('?token=short')).status, 404); assert.equal((await get(`?token=${TOKEN}&x=1`)).status, 404); assert.equal(calls.length, 0);
  assert.equal((await get(`?token=${TOKEN}`, 'POST')).status, 405);
  const ok = await get(`?token=${TOKEN}`); assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('cache-control'), 'no-store'); assert.match(ok.headers.get('x-robots-tag') ?? '', /noindex/);
  assert.deepEqual(calls, [['project_report_by_token_v1', { p_token: TOKEN }]]);
  data = null; assert.equal((await get(`?token=${TOKEN}`)).status, 404);
});

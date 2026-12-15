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
  const db = { rpc: async (n: string, a: any) => { calls.push([n, a]); return err ? { data: null, error: err } : { data: { title: 'Villa', hideAmounts: false, created: [{ shareId: P, token: TOKEN, recipientEmail: null, expiresAt: '2027-01-01T00:00:00Z' }], shares: [] }, error: null }; } };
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
test('report share handler: e-mails one personal link per recipient, hides the token when sent', async () => {
  const sent: any[] = []; let failFor = '';
  const db = { rpc: async () => ({ data: { title: 'Villa', hideAmounts: true, created: [
    { shareId: P, token: TOKEN, recipientEmail: 'a@b.co', expiresAt: '2027-01-01T00:00:00Z' }, { shareId: P.replace('0f9', '1f9'), token: 'b'.repeat(64), recipientEmail: 'c@d.co', expiresAt: '2027-01-01T00:00:00Z' }], shares: [] }, error: null }) };
  const mailer = { publicUrl: () => 'https://dao.test', send: async (m: any) => { if (m.to === failFor) throw new Error('x'); sent.push(m); } };
  const api = createProjectReportShareHandler(db, async () => ({ id: 'u' }), mailer);
  failFor = 'c@d.co';
  const res = await api(new Request('https://dao.test/x', { method: 'POST', headers: { authorization: 'Bearer ok' }, body: JSON.stringify({ action: 'create', projectId: P, recipients: ['a@b.co', 'c@d.co'], hideAmounts: true }) }));
  const body = await res.json(); assert.equal(res.status, 200);
  assert.equal(sent.length, 1); assert.equal(sent[0].url, `https://dao.test/rapport/${TOKEN}`); assert.equal(sent[0].amountsHidden, true);
  assert.equal(body.data.created[0].emailSent, true); assert.equal(body.data.created[0].token, null);
  assert.equal(body.data.created[1].emailSent, false); assert.equal(body.data.created[1].token, 'b'.repeat(64)); // échec d'envoi : lien à copier
  assert.equal(normalizeReportShareCommand({ action: 'create', projectId: P, recipients: ['x'] }), null);
  assert.equal((normalizeReportShareCommand({ action: 'create', projectId: P, recipients: ['a@b.co', 'A@B.co'] })?.recipients as string[] | undefined)?.length, 1);
  assert.equal(normalizeReportShareCommand({ action: 'create', projectId: P, hideAmounts: 'yes' }), null);
});
test('report email message: personal link, validity, no amounts', async () => {
  const { projectReportMessage } = await import('../src/services/ResendEmailTransport.js');
  const m = projectReportMessage({ to: 'a@b.co', title: 'Villa <b>', url: 'https://dao.test/rapport/x', expiresAt: '2027-01-01T00:00:00Z', amountsHidden: true, shareId: P }, 'D.A.O <no-reply@dao.test>');
  assert.deepEqual(m.to, ['a@b.co']); assert.match(m.text, /rapport\/x/); assert.match(m.text, /montants ne sont pas affichés/); assert.doesNotMatch(m.html, /<b>/);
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

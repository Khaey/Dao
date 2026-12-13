import test from 'node:test';
import assert from 'node:assert/strict';
import { SiteProofsService } from '../src/services/SiteProofsService.js';
import { createSiteProofsHandler } from '../src/server/siteProofsHandler.js';

const P = '11111111-1111-4111-8111-111111111111';
function make(rpc: any, actor: any = { id: 'u' }) {
  return createSiteProofsHandler(new SiteProofsService({ rpc }), async () => actor);
}
const get = (qs: string) => new Request('http://x/api/projects/proofs?' + qs, { headers: { authorization: 'Bearer t' } });

test('proofs: forwards filters to the read-only RPC', async () => {
  let args: any;
  const h = make(async (_n: string, a: any) => { args = a; return { data: { items: [], summary: {} }, error: null }; });
  const r = await h(get(`project_id=${P}&level=observed&limit=10`));
  assert.equal(r.status, 200);
  assert.equal(args.p_level, 'observed');
  assert.equal(args.p_limit, 10);
  assert.equal(args.p_award_item_id, null);
  assert.equal(r.headers.get('cache-control'), 'private, no-store');
});

test('proofs: rejects bad input, wrong method, anonymous and forbidden', async () => {
  const ok = async () => ({ data: {}, error: null });
  assert.equal((await make(ok)(get('project_id=nope'))).status, 400);
  assert.equal((await make(ok)(get(`project_id=${P}&level=declared`))).status, 400);
  assert.equal((await make(ok)(get(`project_id=${P}&before_id=${P}`))).status, 400);
  assert.equal((await make(ok)(get(`project_id=${P}&limit=500`))).status, 400);
  assert.equal((await make(ok)(new Request('http://x/', { method: 'POST' }))).status, 405);
  assert.equal((await make(ok, null)(get(`project_id=${P}`))).status, 401);
  const denied = make(async () => ({ data: null, error: { code: '42501' } }));
  assert.equal((await denied(get(`project_id=${P}`))).status, 403);
});

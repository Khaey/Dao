import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSupplyPhotosHandler } from '../src/server/supplyPhotosHandler.js';

const order = '10000000-0000-4000-8000-000000000001', photo = '10000000-0000-4000-8000-000000000002', actor = '10000000-0000-4000-8000-000000000003';
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1, 2]);
function setup(o: { answers?: Record<string, any>; bytes?: Uint8Array | null; signedIn?: boolean } = {}) {
  const calls: [string, string, any][] = [];
  const db = (from: string) => ({ rpc: async (name: string, input: any) => { calls.push([from, name, input]); return { data: null, error: null, ...(o.answers?.[name] ?? {}) }; } });
  const handler = createSupplyPhotosHandler({ db: db('caller'), service: () => db('service'), resolveActor: async () => o.signedIn === false ? null : { id: actor }, signUpload: async path => `token:${path}`,
    readUpload: async () => o.bytes === undefined ? jpeg : o.bytes, signRead: async paths => Object.fromEntries(paths.map(path => [path, `https://files.invalid/${path}`])) });
  const post = (body: unknown) => handler(new Request('https://dao.invalid/api/supply/photos', { method: 'POST', body: JSON.stringify(body) }));
  return { calls, handler, post };
}
const upload = { action: 'upload', orderId: order, side: 'buyer', step: 'received', mime: 'image/jpeg', size: 5, key: 'cle-de-test-1' };
const file = { data: { path: 'supply/x.jpg', mime: 'image/jpeg', size: 5, ready: false } };

test('supply photos: the caller asks for a place under their own rights; the path comes from the database', async () => {
  const { post, calls } = setup({ answers: { supply_photo_v1: { data: { id: photo, path: 'supply/x.jpg', ready: false } } } });
  const response = await post(upload); assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, { id: photo, path: 'supply/x.jpg', token: 'token:supply/x.jpg' });
  assert.deepEqual(calls.map(call => call.slice(0, 2)), [['caller', 'supply_photo_v1']]);
});
test('supply photos: a photo is shown only once its real content is checked', async () => {
  const good = setup({ answers: { supply_photo_check_v1: file } }); assert.equal((await good.post({ action: 'ready', photoId: photo })).status, 200);
  assert.deepEqual(good.calls.map(call => [call[0], call[2].p_actor, call[2].p_ready]), [['service', actor, false], ['service', actor, true]]);
  for (const bytes of [null, new Uint8Array([1, 2, 3, 4, 5]), new Uint8Array([0xff, 0xd8, 0xff])]) { const bad = setup({ answers: { supply_photo_check_v1: file }, bytes }); assert.equal((await bad.post({ action: 'ready', photoId: photo })).status, 400); assert.equal(bad.calls.length, 1); }
});
test('supply photos: reading gives temporary addresses and never the storage path', async () => {
  const { handler } = setup({ answers: { supply_photos_v1: { data: [{ id: photo, step: 'received', by: 'buyer', path: 'supply/x.jpg' }] } } });
  const response = await handler(new Request(`https://dao.invalid/api/supply/photos?order_id=${order}`));
  assert.deepEqual((await response.json()).data, [{ id: photo, step: 'received', by: 'buyer', url: 'https://files.invalid/supply/x.jpg' }]); assert.equal(response.headers.get('cache-control'), 'private, no-store');
});
test('supply photos: refusals stay clear and unknown fields are rejected', async () => {
  assert.equal((await setup({ signedIn: false }).post(upload)).status, 401);
  for (const body of [{ ...upload, path: 'autre' }, { ...upload, step: 'deposit' }, { ...upload, orderId: 'x' }, { action: 'ready', photoId: photo, actor }, null]) { const { post, calls } = setup(); assert.equal((await post(body)).status, 400); assert.equal(calls.length, 0); }
  for (const [error, status] of [[{ code: '42501' }, 403], [{ code: '23514', hint: 'photo_limit' }, 429], [{ code: 'XX000' }, 503]] as const) assert.equal((await setup({ answers: { supply_photo_v1: { error } } }).post(upload)).status, status);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createMaterialChoicesHandler, materialChoiceError, normalizeMaterialCommand } from '../src/server/materialChoicesHandler.js';

const P = '0f9fd432-1111-4222-8333-444455556666', A = '1a2b3c4d-1111-4222-8333-444455556666', C = '2a2b3c4d-1111-4222-8333-444455556666', D = '3a2b3c4d-1111-4222-8333-444455556666';
const key = 'mat-key-0001', url = 'https://dao.test/api/projects/material-choices';
const options = [{ name: 'Grès sable', supplementMillimes: '0', documentId: D }, { name: 'Grès bois', supplementMillimes: '-320000' }];
const propose = { action: 'propose', idempotencyKey: key, awardItemId: A, title: 'Carrelage', deadline: null, options };
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);

test('material commands (#936): strict shape, whole millimes, known fields only', () => {
  assert.deepEqual(normalizeMaterialCommand(propose), { action: 'propose', key, input: { awardItemId: A, title: 'Carrelage', deadline: null, options } });
  assert.ok(normalizeMaterialCommand({ action: 'more', idempotencyKey: key, choiceId: C, request: 'Plus foncé' }));
  for (const bad of [{ ...propose, price: 1 }, { ...propose, options: [options[0]] }, { ...propose, options: [options[0], { name: 'B', supplementMillimes: 1.5 }] }, { ...propose, options: [options[0], { name: '' }] },
    { ...propose, options: [options[0], { name: 'B', url: 'https://x' }] }, { ...propose, deadline: '08/01/2027' }, { ...propose, title: 'x' }, { action: 'choose', idempotencyKey: key, choiceId: C },
    { action: 'order', idempotencyKey: key, choiceId: C, optionId: D }, { action: 'delete', idempotencyKey: key, choiceId: C }, { action: 'constructor', idempotencyKey: key, choiceId: C }, { action: 'order', idempotencyKey: 'x', choiceId: C }])
    assert.equal(normalizeMaterialCommand(bad), null, JSON.stringify(bad));
});

test('material errors (#936): readable, no SQL leak', () => {
  assert.equal(materialChoiceError({ code: '23514', hint: 'material_state' }).status, 409);
  assert.equal(materialChoiceError({ code: '42501' }).status, 403);
  assert.equal(materialChoiceError({ code: 'XX000', message: 'relation secrète' }).message.includes('secrète'), false);
});

function harness(file: { status: string; bytes: Uint8Array | null; size?: number }, commandError: any = null) {
  const calls: string[] = [], signed: string[] = [];
  const snapshot = () => ({ projectId: P, lots: [], maxOptions: 4, canPropose: true, choices: [{ id: C, options: [{ id: '1', documentId: D }, { id: '2', documentId: null }] }] });
  const db = { rpc: async (name: string) => { calls.push(name); return name === 'material_photo_upload_v1' ? { data: { documentId: D, path: 'project/x.jpg', status: file.status }, error: null } : { data: commandError ? null : snapshot(), error: name === 'material_choice_command_v1' ? commandError : null }; } };
  const service = () => ({ rpc: async (_: string, args: any) => { calls.push(`check:${args.p_step}:${args.p_actor}`); return { data: { status: file.status, path: 'project/x.jpg', mime: 'image/jpeg', size: file.size ?? jpeg.length }, error: null }; } });
  const api = createMaterialChoicesHandler({ db, service, resolveActor: async auth => auth === 'Bearer valid' ? { id: 'actor' } : null, readUpload: async () => file.bytes,
    signUpload: async path => { signed.push(path); return 'jeton'; }, photoUrls: async ids => Object.fromEntries(ids.map(x => [x, `https://files.test/${x}`])) });
  const post = (body: unknown) => api(new Request(url, { method: 'POST', headers: { authorization: 'Bearer valid' }, body: JSON.stringify(body) }));
  return { api, post, calls, signed };
}

test('material handler (#936): JWT required, private responses, photo addresses only for returned options', async () => {
  const h = harness({ status: 'approved', bytes: null });
  assert.equal((await h.api(new Request(`${url}?project_id=${P}`))).status, 401); assert.equal(h.calls.length, 0);
  const read = await h.api(new Request(`${url}?project_id=${P}`, { headers: { authorization: 'Bearer valid' } }));
  assert.equal(read.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual((await read.json()).data.choices[0].options, [{ id: '1', documentId: D, photoUrl: `https://files.test/${D}` }, { id: '2', documentId: null }]);
  assert.equal((await h.api(new Request(`${url}?project_id=${P}&x=1`, { headers: { authorization: 'Bearer valid' } }))).status, 400);
  assert.equal((await h.api(new Request(url, { method: 'DELETE', headers: { authorization: 'Bearer valid' } }))).status, 405);
});

test('material handler (#936): real photo content checked before the choice is sent', async () => {
  const good = harness({ status: 'quarantined', bytes: jpeg });
  assert.equal((await good.post(propose)).status, 200);
  assert.deepEqual(good.calls, ['check:read:actor', 'check:approve:actor', 'material_choice_command_v1']);
  for (const file of [{ status: 'quarantined', bytes: null }, { status: 'quarantined', bytes: new TextEncoder().encode('<html>') }, { status: 'quarantined', bytes: jpeg, size: 99 }, { status: 'rejected', bytes: jpeg }]) {
    const h = harness(file); assert.equal((await h.post(propose)).status, 400); assert.equal(h.calls.includes('material_choice_command_v1'), false);
  }
  const upload = await good.post({ action: 'upload', awardItemId: A, mime: 'image/jpeg', size: 6, idempotencyKey: key });
  assert.deepEqual((await upload.json()).data, { documentId: D, path: 'project/x.jpg', token: 'jeton' }); assert.deepEqual(good.signed, ['project/x.jpg']);
  const changed = harness({ status: 'approved', bytes: null }, { code: '23514', hint: 'material_state' });
  assert.equal((await changed.post({ action: 'order', idempotencyKey: key, choiceId: C })).status, 409);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectLocationsHandler, locationErrorMessage, normalizeLocationCommand } from '../src/server/projectLocationsHandler.js';

const P = '0f9fd432-1111-4222-8333-444455556666';
const L = '1a2b3c4d-1111-4222-8333-444455556666';
const M = '2a2b3c4d-1111-4222-8333-444455556666';
const I = '4a2b3c4d-1111-4222-8333-444455556666';

test('location commands: strict shape, lower-cased ids, trimmed names, no rights field accepted', () => {
  assert.deepEqual(normalizeLocationCommand({ action: 'create', idempotencyKey: 'loc-key-0001', projectId: P.toUpperCase(), parentId: L, names: ['  Salle 1 ', 'Salle 2'] }),
    { action: 'create', key: 'loc-key-0001', input: { projectId: P, parentId: L, names: ['Salle 1', 'Salle 2'] } });
  assert.deepEqual(normalizeLocationCommand({ action: 'move', idempotencyKey: 'loc-key-0002', locationId: L, expectedRevision: 2, parentId: null }),
    { action: 'move', key: 'loc-key-0002', input: { locationId: L, expectedRevision: 2, parentId: null } });
  assert.deepEqual(normalizeLocationCommand({ action: 'rename_level', idempotencyKey: 'loc-key-0003', projectId: P, depth: 1, label: ' Aile ' })?.input, { projectId: P, depth: 1, label: 'Aile' });
  assert.deepEqual(normalizeLocationCommand({ action: 'assign_items', idempotencyKey: 'loc-key-0004', projectId: P, locationId: null, itemIds: [I] })?.input, { projectId: P, locationId: null, itemIds: [I] });
  assert.deepEqual(normalizeLocationCommand({ action: 'link', idempotencyKey: 'loc-key-0006', projectId: P, kind: 'technical_reserve', subjectIds: [I], locationId: L.toUpperCase() })?.input,
    { projectId: P, kind: 'technical_reserve', locationId: L, subjectIds: [I] });
  for (const bad of [
    { action: 'link', idempotencyKey: 'loc-key-0006', projectId: P, kind: 'invoice', subjectIds: [I], locationId: L },
    { action: 'link', idempotencyKey: 'loc-key-0006', projectId: P, kind: 'takeoff', subjectIds: [], locationId: L },
    { action: 'create', idempotencyKey: 'loc-key-0001', projectId: P, names: [] },
    { action: 'create', idempotencyKey: 'loc-key-0001', projectId: P, names: ['  '] },
    { action: 'create', idempotencyKey: 'loc-key-0001', projectId: P, names: ['x'], role: 'admin' },
    { action: 'create', idempotencyKey: 'short', projectId: P, names: ['x'] },
    { action: 'rename', idempotencyKey: 'loc-key-0001', locationId: L, expectedRevision: 1 },
    { action: 'rename', idempotencyKey: 'loc-key-0001', locationId: L, expectedRevision: 1, name: 'x', parentId: M },
    { action: 'move', idempotencyKey: 'loc-key-0001', locationId: L, expectedRevision: 1 },
    { action: 'retire', idempotencyKey: 'loc-key-0001', locationId: L, expectedRevision: 0 },
    { action: 'retire', idempotencyKey: 'loc-key-0001', locationId: L, expectedRevision: 1, name: 'x' },
    { action: 'reorder', idempotencyKey: 'loc-key-0001', projectId: P, orderedIds: ['pas-un-uuid'] },
    { action: 'rename_level', idempotencyKey: 'loc-key-0001', projectId: P, depth: 100, label: 'x' },
    { action: 'assign_items', idempotencyKey: 'loc-key-0001', projectId: P, itemIds: [] },
    { action: 'delete', idempotencyKey: 'loc-key-0001', locationId: L, expectedRevision: 1 },
  ]) assert.equal(normalizeLocationCommand(bad), null, JSON.stringify(bad));
});

test('location errors: lock, conflict and refusal are explained without leaking SQL', () => {
  assert.equal(locationErrorMessage({ code: '23514', hint: 'work_items_locked:published' }).code, 'LOCKED');
  assert.equal(locationErrorMessage({ code: '40001' }).status, 409);
  assert.equal(locationErrorMessage({ code: '42501' }).status, 403);
  assert.equal(locationErrorMessage({ code: 'XX000', message: 'relation secrète' }).message.includes('secrète'), false);
});

test('location handler: JWT required, allowlisted RPCs, private no-store responses', async () => {
  const calls: Array<{ name: string; args: any }> = [];
  const db = { rpc: async (name: string, args: any) => { calls.push({ name, args }); return { data: { projectId: P }, error: null }; } };
  const api = createProjectLocationsHandler(db, async auth => auth === 'Bearer valid' ? { id: 'actor' } : null);
  assert.equal((await api(new Request(`https://dao.test/api/projects/locations?project_id=${P}`))).status, 401);
  const auth = { authorization: 'Bearer valid' };
  const read = await api(new Request(`https://dao.test/api/projects/locations?project_id=${P}&parent_id=${L}&q=salle&include_retired=true`, { headers: auth }));
  assert.equal(read.status, 200); assert.equal(read.headers.get('cache-control'), 'private, no-store');
  assert.equal((await api(new Request(`https://dao.test/api/projects/locations?project_id=${P}&location_id=${L}`, { headers: auth }))).status, 400);
  assert.equal((await api(new Request(`https://dao.test/api/projects/locations?project_id=${P}&evil=1`, { headers: auth }))).status, 400);
  assert.equal((await api(new Request(`https://dao.test/api/projects/locations?location_id=${L}`, { headers: auth }))).status, 200);
  const posted = await api(new Request('https://dao.test/api/projects/locations', { method: 'POST', headers: auth, body: JSON.stringify({ action: 'retire', idempotencyKey: 'loc-key-0005', locationId: L, expectedRevision: 3 }) }));
  assert.equal(posted.status, 200);
  const links = await api(new Request(`https://dao.test/api/projects/locations?project_id=${P}&links=true&kind=native_activity&under=${L}&limit=50`, { headers: auth }));
  assert.equal(links.status, 200);
  assert.equal((await api(new Request(`https://dao.test/api/projects/locations?project_id=${P}&links=true&kind=invoice`, { headers: auth }))).status, 400);
  const linked = await api(new Request('https://dao.test/api/projects/locations', { method: 'POST', headers: auth, body: JSON.stringify({ action: 'link', idempotencyKey: 'loc-key-0007', projectId: P, kind: 'takeoff', subjectIds: [I], locationId: null }) }));
  assert.equal(linked.status, 200);
  assert.equal((await api(new Request('https://dao.test/api/projects/locations', { method: 'POST', headers: auth, body: '{"action":"retire"}' }))).status, 400);
  assert.equal((await api(new Request('https://dao.test/api/projects/locations', { method: 'DELETE', headers: auth }))).status, 405);
  assert.deepEqual(calls.map(c => c.name), ['project_locations_v1', 'project_location_history_v1', 'project_location_command_v1', 'project_location_links_v1', 'project_location_link_command_v1']);
  assert.deepEqual(calls[0].args, { p_project_id: P, p_query: { parentId: L, q: 'salle', includeRetired: true } });
  const denied = createProjectLocationsHandler({ rpc: async () => ({ data: null, error: { code: '42501' } }) }, async () => ({ id: 'a' }));
  assert.equal((await denied(new Request(`https://dao.test/api/projects/locations?project_id=${P}`, { headers: auth }))).status, 403);
});

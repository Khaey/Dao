import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeOptionalPhone } from '../src/lib/phone.js';
import { createDaoApi } from '../src/server/nextHandlers.js';

test('#617 phone normalization keeps +216 as default and accepts international E.164 numbers', () => {
  assert.equal(normalizeOptionalPhone(null), null);
  assert.equal(normalizeOptionalPhone('   '), null);
  assert.equal(normalizeOptionalPhone('53 738 397'), '+21653738397');
  assert.equal(normalizeOptionalPhone('+216 53.738.397'), '+21653738397');
  assert.equal(normalizeOptionalPhone('00216 53 738 397'), '+21653738397');
  assert.equal(normalizeOptionalPhone('+33 6 12 34 56 78'), '+33612345678');
  assert.equal(normalizeOptionalPhone('0033 6 12 34 56 78'), '+33612345678');
  assert.equal(normalizeOptionalPhone('+1 (514) 555-0199'), '+15145550199');
  for (const invalid of ['0612345678', '+0123456789', '+12345', '+1234567890123456', 'abc', '+33 6 12 34 56 78 ext 4']) {
    assert.throws(() => normalizeOptionalPhone(invalid), (error: any) => error.code === 'BAD_REQUEST', invalid);
  }
  assert.throws(() => normalizeOptionalPhone(33612345678 as unknown), (error: any) => error.code === 'BAD_REQUEST');
});

test('#617 profile and private project details forward normalized international phones and reject invalid ones before the RPC', async () => {
  const profiles: any[] = []; const details: any[] = [];
  const api = createDaoApi({ projects: { upsertPrivateDetails: async (input: any) => { details.push(input); return input; } }, publications: {}, bids: {}, awards: {}, documents: {},
    profiles: { initialize: async (input: any) => { profiles.push(input); return input; }, update: async (input: any) => { profiles.push(input); return input; } } } as any, async () => ({ id: 'user' }));
  const post = (body: unknown) => new Request('http://localhost/api/x', { method: 'POST', body: JSON.stringify(body), headers: { authorization: 'Bearer jwt', 'content-type': 'application/json' } });
  assert.equal((await api.initializeProfile(post({ account_type: 'client', phone_e164: '+33 6 12 34 56 78' }))).status, 200);
  assert.equal(profiles[0].phone_e164, '+33612345678');
  assert.equal((await api.upsertProjectPrivateDetails(post({ project_id: 'p', contact_phone: '0049 151 2345 6789' }))).status, 200);
  assert.equal(details[0].contact_phone, '+4915123456789');
  assert.equal((await api.upsertProjectPrivateDetails(post({ project_id: 'p', contact_phone: '' }))).status, 200);
  assert.equal(details[1].contact_phone, null);
  const rejected = await api.upsertProjectPrivateDetails(post({ project_id: 'p', contact_phone: '06 12 34 56 78' }));
  assert.equal(rejected.status, 400);
  assert.equal(details.length, 2);
});

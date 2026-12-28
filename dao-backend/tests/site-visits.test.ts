import assert from 'node:assert/strict';
import test from 'node:test';
import { createVisitCounter, type VisitBatch } from '../src/services/SiteVisits.js';
import { createSiteVisitsAdminHandler, createVisitHandler } from '../src/server/siteVisitsHandler.js';

const PHONE = 'Mozilla/5.0 (iPhone)', PC = 'Mozilla/5.0 (Windows NT 10.0)';

test('site visits: one visitor counts once a day, robots never, and only totals are saved', async () => {
  let clock = Date.parse('2026-12-28T10:00:00Z');
  const saved: VisitBatch[] = [];
  const counter = createVisitCounter(async batch => { saved.push(structuredClone(batch)); }, () => clock);
  counter.record('accueil', '1.1.1.1', PHONE); counter.record('simulateur', '1.1.1.1', PHONE); counter.record('accueil', '2.2.2.2', PC);
  assert.equal(counter.record('accueil', '3.3.3.3', 'Mozilla/5.0 (compatible; Googlebot/2.1)'), false);
  assert.equal(counter.record('/app/dao', '1.1.1.1', PHONE), false);
  assert.equal(counter.record('accueil', null, PHONE), false);
  await counter.flush();
  assert.deepEqual(saved, [{ day: '2026-12-28', visitors: 2, views: { accueil: 2, simulateur: 1 } }]);
  assert.doesNotMatch(JSON.stringify(saved), /1\.1\.1\.1|iPhone/);
  await counter.flush(); assert.equal(saved.length, 1, 'rien à écrire, aucune requête');
  counter.record('accueil', '1.1.1.1', PHONE); await counter.flush();
  assert.deepEqual(saved[1], { day: '2026-12-28', visitors: 0, views: { accueil: 1 } });
  clock = Date.parse('2026-12-28T23:30:00Z'); // 0 h 30 à Tunis : nouveau jour
  counter.record('accueil', '1.1.1.1', PHONE); await counter.flush();
  assert.deepEqual(saved[2], { day: '2026-12-29', visitors: 1, views: { accueil: 1 } });
});

test('site visits: a failed write is kept, merged with newer visits, then dropped when too old', async () => {
  let clock = Date.parse('2026-12-28T10:00:00Z'), broken = true;
  const saved: VisitBatch[] = [];
  const counter = createVisitCounter(async batch => {
    if (broken) { counter.record('simulateur', '9.9.9.9', PC); throw new Error('base'); }
    saved.push(batch);
  }, () => clock);
  counter.record('accueil', '1.1.1.1', PHONE); await counter.flush();
  broken = false; await counter.flush();
  assert.deepEqual(saved, [{ day: '2026-12-28', visitors: 2, views: { simulateur: 1, accueil: 1 } }]);
  counter.record('accueil', '1.1.1.1', PHONE); clock += 3 * 86_400_000; await counter.flush(); await counter.flush();
  assert.equal(saved.length, 1);
});

test('site visits: one visitor cannot inflate the page count without limit', async () => {
  const saved: VisitBatch[] = [];
  const counter = createVisitCounter(async batch => { saved.push(batch); });
  for (let i = 0; i < 1000; i++) counter.record('accueil', '1.1.1.1', PHONE);
  await counter.flush();
  assert.equal(saved[0].views.accueil, 300);
});

test('site visits handlers: silent public signal, Admin read refused without session or role', async () => {
  const calls: unknown[][] = [];
  const signal = createVisitHandler((...args) => { calls.push(args); });
  const post = (body: string) => signal(new Request('https://dao.test/api/public/visit', { method: 'POST', body, headers: { 'x-forwarded-for': '1.1.1.1, 10.0.0.1', 'user-agent': PHONE, 'content-length': String(body.length) } }));
  assert.equal((await post('accueil')).status, 204); assert.equal((await post('x'.repeat(500))).status, 204);
  assert.equal((await signal(new Request('https://dao.test/api/public/visit', { method: 'POST', body: 'accueil', headers: { 'x-forwarded-for': '1.1.1.1', 'user-agent': PHONE } }))).status, 204, 'taille inconnue : ignoré');
  assert.deepEqual(calls, [['accueil', '1.1.1.1', PHONE]]);
  assert.equal((await signal(new Request('https://dao.test/api/public/visit'))).status, 405);
  const read = (actor: { id: string } | null, result: { data: any; error: any }) => createSiteVisitsAdminHandler({ rpc: async () => result }, async () => actor)(new Request('https://dao.test/api/dao/visits'));
  assert.equal((await read(null, { data: {}, error: null })).status, 401);
  assert.equal((await read({ id: 'u' }, { data: null, error: { code: '42501' } })).status, 403);
  assert.equal((await read({ id: 'u' }, { data: null, error: { code: 'XX000' } })).status, 503);
  assert.deepEqual(await (await read({ id: 'u' }, { data: { days: [] }, error: null })).json(), { data: { days: [] } });
});

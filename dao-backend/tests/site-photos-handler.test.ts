import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createPhoneAlertsHandler, createSitePhotosHandler } from '../src/server/sitePhotosHandler.js';
import { notificationTitles, type NotificationKind } from '../src/notifications/contract.js';
import { alertMessage, drainPhoneAlerts, type PhoneAlert } from '../src/services/PhoneAlertWorker.js';
import { createPushIdentity, encryptPush, knownPushEndpoint, sendPush, vapidAuthorization } from '../src/services/webPush.js';

const id = '11111111-1111-4111-8111-111111111111', other = '22222222-2222-4222-8222-222222222222';
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 1, 2]);
type Call = [string, Record<string, unknown>];
function setup(options: { file?: Uint8Array | null; status?: string; entryError?: object; attachError?: object } = {}) {
  const user: Call[] = [], admin: Call[] = [];
  const db = { rpc: async (name: string, args: Record<string, unknown>) => { user.push([name, args]);
    if (name === 'site_photo_upload_v1') return { data: { documentId: id, path: 'project/x/y.jpg', status: options.status ?? 'quarantined' }, error: null };
    if (name === 'site_photo_entry_v1' && options.entryError) return { data: null, error: options.entryError };
    if (name === 'site_photo_attach_v1' && options.attachError) return { data: null, error: options.attachError };
    if (name === 'site_photo_journal_v1') return { data: { entries: Array.from({ length: 20 }, () => ({ id, createdAt: '2026-12-25T10:00:00.123456+00:00', photos: [{ documentId: id, mime: 'image/jpeg' }, { documentId: other, mime: 'application/pdf' }] })) }, error: null };
    return { data: { id, projectId: id }, error: null }; } };
  const service = () => ({ rpc: async (name: string, args: Record<string, unknown>) => { admin.push([name, args]);
    if (name === 'site_photo_check_v1') return { data: { status: options.status ?? 'quarantined', path: 'p', mime: 'image/jpeg', size: jpeg.length }, error: null };
    if (name === 'push_identity_v1') return { data: args.p_public_key ? { publicKey: args.p_public_key, privateKey: args.p_private_key } : null, error: null };
    return { data: null, error: null }; } });
  const ports = { db, service, resolveActor: async (header: string | null) => header ? { id: other } : null, signUpload: async (path: string) => `jeton:${path}`,
    readUpload: async () => options.file === undefined ? jpeg : options.file, photoUrls: async (ids: string[]) => Object.fromEntries(ids.map(key => [key, `lien:${key}`])) };
  const handler = createSitePhotosHandler(ports);
  const post = (body: unknown, signed = true) => handler(new Request('https://dao.test/api', { method: 'POST', body: JSON.stringify(body), headers: signed ? { authorization: 'Bearer x' } : {} }));
  const get = (query: string) => handler(new Request(`https://dao.test/api?${query}`, { headers: { authorization: 'Bearer x' } }));
  return { user, admin, post, get, ports };
}
const send = { action: 'send', awardItemId: id, note: 'Seuil posé', documentIds: [id], key: 'envoi-12345678' };

test('a photo is approved only after its real content was checked, then the entry is recorded', async () => {
  const ok = setup(); const response = await ok.post(send);
  assert.equal(response.status, 200);
  assert.deepEqual(ok.admin.slice(0, 2).map(call => call[1].p_step), ['read', 'approve']);
  assert.equal(ok.user[0][0], 'site_photo_entry_v1');
  for (const [file, status, code] of [[null, 409, 'PHOTO_MISSING'], [Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d]), 400, 'FILE'], [jpeg.slice(0, 4), 400, 'FILE']] as const) {
    const bad = setup({ file }); const refused = await bad.post(send);
    assert.equal(refused.status, status); assert.equal((await refused.json()).code, code);
    assert.equal(bad.user.length, 0); assert.ok(!bad.admin.some(call => call[1].p_step === 'approve'));
  }
});
test('photos can be attached idempotently to an existing declaration or intervention', async () => {
  const s = setup(); const response = await s.post({ action: 'attach', eventId: other, documentIds: [id], key: 'attach-12345678' });
  assert.equal(response.status, 200);
  assert.deepEqual(s.user.at(-1), ['site_photo_attach_v1', { p_event_id: other, p_document_ids: [id], p_idempotency_key: 'attach-12345678' }]);
  const denied = await setup({ attachError: { code: '42501', message: 'SECRET' } }).post({ action: 'attach', eventId: other, documentIds: [id], key: 'attach-12345678' });
  assert.equal(denied.status, 403); assert.ok(!(await denied.text()).includes('SECRET'));
});
test('an interrupted upload can be replayed, and an already checked photo is not sent twice', async () => {
  const body = { action: 'upload', awardItemId: id, mime: 'image/jpeg', size: 5, key: 'photo-12345678' };
  assert.deepEqual((await (await setup().post(body)).json()).data, { documentId: id, path: 'project/x/y.jpg', token: 'jeton:project/x/y.jpg' });
  assert.equal((await (await setup({ status: 'approved' }).post(body)).json()).data.token, null);
});
test('invalid commands, missing sessions and database refusals never leak details', async () => {
  assert.equal((await setup().post(send, false)).status, 401);
  for (const bad of [{}, [], { ...send, documentIds: [] }, { ...send, documentIds: Array(11).fill(id) }, { ...send, percent: 1.5 }, { ...send, actorId: other }, { action: 'answer', eventId: id, outcome: 'technical_validated', key: 'abcdefgh' }, { action: 'reply', observationId: 'x', body: 'ok' }]) {
    const s = setup(); assert.equal((await s.post(bad)).status, 400); assert.equal(s.user.length, 0);
  }
  const denied = await setup({ entryError: { code: '42501', message: 'SECRET' } }).post(send);
  assert.equal(denied.status, 403); assert.ok(!(await denied.text()).includes('SECRET'));
});
test('the journal cursor keeps database microseconds', async () => {
  const s = setup(); const page = (await (await s.get(`project_id=${id}`)).json()).data;
  assert.equal(page.entries[0].photos[0].url, `lien:${id}`); assert.equal(page.entries[0].photos[1].url, undefined);
  assert.equal(page.next, `2026-12-25T10:00:00.123456+00:00~${id}`);
  await s.get(`project_id=${id}&before=${encodeURIComponent(page.next)}`);
  assert.equal(s.user[1][1].p_before_created_at, '2026-12-25T10:00:00.123456+00:00');
  assert.equal((await s.get('project_id=x')).status, 400); assert.equal((await s.get(`project_id=${id}&before=hier`)).status, 400);
});
const photo: PhoneAlert = { id: other, kind: 'site_photo', targetId: id, sourceId: other, workspace: 'client', note: 'Salle de bain terminée', projectTitle: 'Villa Ennasr', contractorName: 'Atelier Mosaïque', photos: 2, text: null };
test('the queue is emptied, every alert is sent once and ended phones are forgotten', async () => {
  const calls: Call[] = [], pushed: string[] = [], queue = [[{ ...photo, subscriptions: [{ id }] }, { id, kind: 'inconnu', targetId: id, subscriptions: [{ id }] }], []];
  const db = { rpc: async (name: string, args: Record<string, unknown>) => { calls.push([name, args]);
    return { data: name === 'push_claim_v1' ? queue.shift() : name === 'push_identity_v1' ? { publicKey: 'p', privateKey: 'k' } : null, error: null }; } };
  const push = (async (_rows: unknown[], message: (language: 'fr' | 'ar') => { title: string }) => { pushed.push(message('fr').title); return ['mort']; }) as unknown as typeof sendPush;
  assert.equal(await drainPhoneAlerts(db, undefined, push), 2);
  assert.deepEqual(pushed, ['Salle de bain terminée'], 'an unknown kind never blocks the others');
  assert.deepEqual(calls.find(call => call[0] === 'push_forget_v1')![1], { p_ids: ['mort'] });
  await assert.rejects(() => drainPhoneAlerts({ rpc: async () => ({ data: null, error: new Error('x') }) }, undefined, push));
});
test('alert texts are short, in the language of the phone', () => {
  const fr = alertMessage(photo, 'fr');
  assert.equal(fr.title, 'Salle de bain terminée'); assert.equal(fr.body, 'Atelier Mosaïque a ajouté 2 photos à Villa Ennasr.'); assert.equal(fr.url, `/app/carnet/${id}?photo=${other}&alerte=${other}`);
  assert.ok(alertMessage(photo, 'ar').body.includes('زوز تصاور')); assert.equal(alertMessage({ ...photo, kind: 'site_photo_question', text: 'x'.repeat(400) }, 'fr').body.length, 180);
});
test('every bell notification has an alert: its title, its project and the screen it opens', () => {
  for (const kind of Object.keys(notificationTitles) as NotificationKind[]) {
    const message = alertMessage({ id, kind, targetId: id, sourceId: other, workspace: 'contractor', projectTitle: 'Villa Ennasr', note: 'Seuil posé', contractorName: 'A', photos: 1 }, 'fr');
    assert.ok(message.title && message.tag, kind); assert.ok(message.url.startsWith('/app/') && message.url.includes(`alerte=${id}`), kind);
  }
  const make = (more: Partial<PhoneAlert>) => alertMessage({ id, kind: 'bid_result', targetId: other, workspace: 'contractor', projectTitle: 'Villa Ennasr', ...more }, 'fr');
  assert.equal(make({ result: 'selected' }).title, 'Votre offre est retenue'); assert.equal(make({ result: 'autre' }).title, 'Résultat de votre offre par lot'); assert.equal(make({}).body, 'Villa Ennasr');
  assert.equal(make({ kind: 'bid_received' }).url, `/app/publications/${other}?alerte=${id}#offres`);
  assert.equal(make({ kind: 'bid_received', sourceId: id }).url, `/app/projects/${other}?tab=decisions&alerte=${id}#direct-offers`, 'private offer: no publication');
  assert.equal(make({ kind: 'project_message' }).tag, other, 'one alert per conversation');
  assert.deepEqual([make({ kind: 'support_reply', subject: 'Mon compte' }).url, make({ kind: 'support_request' }).url], ['/app/messages?onglet=assistance', `/app/dao/support?ticket=${other}`]);
  const ar = alertMessage({ id, kind: 'bid_received', targetId: other, projectTitle: 'Villa' }, 'ar', text => text === 'Nouvelle offre reçue' ? 'جاك عرض جديد' : text);
  assert.equal(ar.title, '\u200fجاك عرض جديد'); assert.equal(ar.dir, 'rtl');
});
test('a reminder, grouped photos and the morning summary say what they are', () => {
  const contract = { id, kind: 'contract_received' as const, targetId: other, projectTitle: 'Villa Ennasr', reminder: true };
  assert.equal(alertMessage(contract, 'fr').title, 'Rappel : Contrat de travaux à lire'); assert.equal(alertMessage({ ...contract, reminder: false }, 'fr').title, 'Contrat de travaux à lire');
  const grouped = alertMessage({ ...photo, photos: 10, grouped: true }, 'fr');
  assert.equal(grouped.title, 'Nouvelles photos du chantier'); assert.equal(grouped.body, '10 photos ajoutées à Villa Ennasr.');
  const night = alertMessage({ id, kind: 'night_summary', targetId: id, count: 5 }, 'fr');
  assert.deepEqual([night.title, night.body, night.url], ['5 nouvelles notifications', 'Arrivées pendant la nuit.', '/app/notifications']);
});
test('alert choices: read and written for the caller only, nothing unexpected accepted', async () => {
  const s = setup(); const handler = createPhoneAlertsHandler(s.ports);
  const call = (method: string, body?: unknown, query = '') => handler(new Request(`https://dao.test/api${query}`, { method, headers: { authorization: 'Bearer x' }, ...(body ? { body: JSON.stringify(body) } : {}) }));
  assert.equal((await call('GET', undefined, '?view=preferences')).status, 200); assert.equal(s.user[0][0], 'push_preferences_v1');
  for (const bad of [{ muted: 'photos', quiet: true }, { muted: [1], quiet: true }, { muted: [] }, { muted: [], quiet: true, user_id: id }]) assert.equal((await call('PATCH', bad)).status, 400);
  assert.equal((await call('PATCH', { muted: ['photos'], quiet: false })).status, 200); assert.deepEqual(s.user[1], ['push_preferences_update_v1', { p_muted: ['photos'], p_quiet: false }]);
});
test('only known push services can be reached', () => {
  for (const url of ['https://fcm.googleapis.com/fcm/send/a', 'https://web.push.apple.com/a', 'https://updates.push.services.mozilla.com/wpush/v2/a', 'https://wns2-par02p.notify.windows.com/w/?token=a']) assert.ok(knownPushEndpoint(url), url);
  for (const url of ['http://fcm.googleapis.com/a', 'https://fcm.googleapis.com:8443/a', 'https://fcm.googleapis.com.evil.test/a', 'https://127.0.0.1/a', 'https://evilpush.apple.com/a', 'https://a@web.push.apple.com/', 'x', null]) assert.ok(!knownPushEndpoint(url), String(url));
});
test('phone subscription refuses an unknown address and never returns the private key', async () => {
  const s = setup(); const handler = createPhoneAlertsHandler(s.ports);
  const call = (method: string, body?: unknown) => handler(new Request('https://dao.test/api', { method, headers: { authorization: 'Bearer x' }, ...(body ? { body: JSON.stringify(body) } : {}) }));
  const key = (await (await call('GET')).json()).data; assert.deepEqual(Object.keys(key), ['publicKey']); assert.equal(Buffer.from(key.publicKey, 'base64url').length, 65);
  assert.equal((await call('POST', { endpoint: 'https://127.0.0.1/x' })).status, 400); assert.equal(s.user.length, 0);
  assert.equal((await call('POST', { endpoint: 'https://web.push.apple.com/x', p256dh: 'a', auth: 'b', language: 'xx' })).status, 200); assert.equal(s.user[0][1].p_language, 'fr');
  assert.equal((await call('DELETE', { endpoint: 'https://web.push.apple.com/x' })).status, 200); assert.equal(s.user[1][0], 'push_unsubscribe_v1');
});
test('encryption matches the RFC 8291 test vector', () => {
  assert.equal(encryptPush('When I grow up, I want to be a watermelon', 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg',
    { salt: 'DGv6ra1nlYgDCS1FRnbzlw', privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }).toString('base64url'),
  'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});
test('the server signs for the exact push service, and ended subscriptions are reported', async () => {
  const identity = createPushIdentity(); const header = vapidAuthorization('https://web.push.apple.com/abc', identity, 'https://dao.tn');
  const [, token, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!; const [h, p, sig] = token.split('.'); const point = Buffer.from(k, 'base64url');
  assert.equal(JSON.parse(Buffer.from(p, 'base64url').toString()).aud, 'https://web.push.apple.com');
  const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') } });
  assert.ok(verify('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
  const row = (n: string, endpoint: string) => ({ id: n, endpoint, p256dh: identity.publicKey, auth: 'BTBZMqHH6r4Tts7J_aSIgg', language: 'fr' as const });
  const seen: string[] = [];
  const gone = await sendPush([row('vivant', 'https://web.push.apple.com/1'), row('fini', 'https://web.push.apple.com/2'), row('inconnu', 'https://127.0.0.1/3')], () => ({ title: 'x' }), identity, 'https://dao.tn',
    (async (url: string) => { seen.push(url); return new Response(null, { status: url.endsWith('2') ? 410 : 201 }); }) as unknown as typeof fetch);
  assert.deepEqual(gone, ['fini', 'inconnu']); assert.equal(seen.length, 2);
});

test('toucher une alerte ouvre la photo, même si D.A.O. dort en arrière-plan', async () => {
  const click = async (windows: { visibilityState: string; focus?: () => Promise<void>; navigate?: (url: string) => Promise<void> }[]) => {
    const done: string[] = []; const listeners: Record<string, (event: unknown) => void> = {};
    const clients = { matchAll: async () => windows.map(entry => ({ ...entry, focus: entry.focus ?? (async () => { done.push('focus'); }), navigate: entry.navigate ?? (async (url: string) => { done.push(`navigate ${url}`); }) })), openWindow: async (url: string) => { done.push(`open ${url}`); } };
    runInNewContext(readFileSync('../dao-frontend/public/sw.js', 'utf8'), { self: { addEventListener: (name: string, run: (event: unknown) => void) => { listeners[name] = run; }, clients }, URL });
    let work: Promise<unknown> = Promise.resolve();
    listeners.notificationclick({ notification: { close() {}, data: { url: '/app/carnet/x?photo=y' } }, waitUntil: (value: Promise<unknown>) => { work = value; } });
    await Promise.race([work, new Promise(resolve => setTimeout(resolve, 200))]);
    return done;
  };
  const frozen = () => new Promise<void>(() => {});
  assert.deepEqual(await click([]), ['open /app/carnet/x?photo=y']);
  assert.deepEqual(await click([{ visibilityState: 'hidden', focus: frozen, navigate: frozen }]), ['open /app/carnet/x?photo=y'], 'fenêtre endormie : ne jamais l’attendre');
  assert.deepEqual(await click([{ visibilityState: 'visible' }]), ['focus', 'navigate /app/carnet/x?photo=y']);
});

test('alerte en arabe : sens de lecture forcé et phrase par défaut traduite', () => {
  const message = alertMessage({ ...photo, note: 'Photo du chantier', projectTitle: 'Villa', contractorName: 'LOGICLAB', photos: 1, text: null }, 'ar');
  assert.equal(message.title, '\u200fتصويرة من المرمّة');
  assert.ok(message.body.startsWith('\u200fLOGICLAB'));
});

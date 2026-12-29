import test from 'node:test';
import assert from 'node:assert/strict';
import { createTechnicalControlsHandler } from '../src/server/technicalControlsHandler.js';
import { missionInvitationMessage } from '../src/services/ResendEmailTransport.js';
import { notificationHref } from '../src/notifications/contract.js';

const id = '11111111-1111-4111-8111-111111111111', other = '22222222-2222-4222-8222-222222222222';
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 1, 2]);
function setup(options: { file?: Uint8Array; answer?: any; error?: object; mail?: boolean } = {}) {
  const calls: [string, any][] = [], mails: any[] = [];
  const handler = createTechnicalControlsHandler({
    db: { rpc: async (name, args) => { calls.push([name, args]); return { data: options.answer ?? {}, error: options.error ?? null }; } },
    service: () => ({ rpc: async () => ({ data: { status: 'quarantined', path: 'p', mime: 'image/jpeg', size: jpeg.length }, error: null }) }),
    resolveActor: async header => header ? { id: other } : null, readUpload: async () => options.file ?? jpeg,
    photoUrls: async ids => Object.fromEntries(ids.map(key => [key, `lien:${key}`])),
    sendInvitation: async input => { mails.push(input); if (options.mail === false) throw new Error('SECRET'); },
  });
  const post = (body: unknown, signed = true) => handler(new Request('https://dao.test/api', { method: 'POST', body: JSON.stringify(body), headers: signed ? { authorization: 'x' } : {} }));
  return { calls, mails, post, get: (query: string) => handler(new Request(`https://dao.test/api?${query}`, { headers: { authorization: 'x' } })) };
}
const control = { action: 'control', awardItemId: id, inspectionId: null, title: 'Ferraillage', key: 'controle-123', points: [{ label: 'Cales', ok: false, note: 'Ajouter les cales', documentIds: [id] }] };

test('a control is sent only with photos whose content was checked', async () => {
  const good = setup(); assert.equal((await good.post(control)).status, 200);
  assert.equal(good.calls[0][0], 'submit_technical_control_v1'); assert.deepEqual(good.calls[0][1].p_input.points[0].documentIds, [id]);
  const bad = setup({ file: Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d]) }); assert.equal((await bad.post(control)).status, 400); assert.equal(bad.calls.length, 0);
});
test('invalid commands and refusals stay closed and never leak details', async () => {
  assert.equal((await setup().post(control, false)).status, 401);
  for (const body of [{}, [], { ...control, points: [] }, { ...control, actorId: id }, { ...control, points: [{ label: 'x', ok: 'oui', documentIds: [] }] },
    { action: 'reserve', reserveId: id, step: 'withdraw', revision: 1, key: 'reserve-123' }, { action: 'invite', projectId: id, missions: ['prices'] }, { action: 'invite', projectId: id, missions: ['toString'] }]) {
    const s = setup(); assert.equal((await s.post(body)).status, 400); assert.equal(s.calls.length, 0);
  }
  const denied = await setup({ error: { code: '42501', message: 'SECRET' } }).post(control); assert.equal(denied.status, 403); assert.ok(!(await denied.text()).includes('SECRET'));
  assert.equal((await setup({ error: { code: '42501', hint: 'mission_conflict' } }).post({ action: 'invite', projectId: id, missions: ['control'], email: 'a@b.tn' })).status, 409);
});
test('an e-mail is sent only to someone without an account, and a failure is reported', async () => {
  const invite = { action: 'invite', projectId: id, email: 'a@b.tn', missions: ['control', 'plans', 'offers', 'offer_prices'] };
  const waiting = { state: 'waiting', invitationId: id, email: 'a@b.tn', title: 'Villa', inviterName: 'Leïla' };
  const sent = setup({ answer: waiting }); assert.deepEqual((await (await sent.post(invite)).json()).data, { state: 'waiting', sent: true });
  assert.deepEqual(sent.mails[0].missions, ['Contrôle des travaux', 'Plans et études', 'Avis sur les offres reçues']);
  const failed = await setup({ answer: waiting, mail: false }).post(invite); assert.deepEqual((await failed.json()).data, { state: 'waiting', sent: false });
  const known = setup({ answer: { state: 'proposed', mandateId: id } }); assert.deepEqual((await (await known.post(invite)).json()).data, { state: 'proposed' }); assert.equal(known.mails.length, 0);
  const mail = missionInvitationMessage(sent.mails[0], { apiKey: 'x', from: 'D.A.O <a@b.tn>', publicUrl: 'https://dao.test' });
  assert.ok(mail.html.includes('https://dao.test/auth/register#mission=a%40b.tn') && mail.text.includes('Villa'));
});
test('photos get temporary addresses, and each notification opens the right screen', async () => {
  const photo = (documentId: string, mime = 'image/jpeg') => ({ documentId, mime });
  const lot = { news: [{ photos: [photo(id)] }], reserves: [{ photos: [photo(other, 'application/pdf')], correctionPhotos: [photo(id)] }] };
  const data = (await (await setup({ answer: [lot] }).get(`project_id=${id}`)).json()).data;
  assert.equal(data[0].news[0].photos[0].url, `lien:${id}`); assert.equal(data[0].reserves[0].photos[0].url, undefined);
  assert.equal((await setup().get('project_id=x')).status, 400);
  assert.equal(notificationHref('technical_control_correction', id, 'contractor', other), `/app/engineering/controls?controle=${other}`);
  assert.equal(notificationHref('technical_control_result', id, 'client', other), `/app/projects/${id}?tab=works&controle=${other}`);
});

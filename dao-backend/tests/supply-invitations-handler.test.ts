// #1088 — Invitation d'un fournisseur : la base décide, l'e-mail part une fois, un lien ne sort que vers son auteur.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSupplyInvitationsHandler } from '../src/server/supplyInvitationsHandler.js';
import { supplyInvitationMessage } from '../src/services/ResendEmailTransport.js';
import { notificationHref, notificationTitles, type NotificationKind } from '../src/notifications/contract.js';

const id = '40000000-0000-4000-8000-000000000001';
function handler(result: { data?: unknown; error?: unknown }, options: { actor?: null; mail?: Error } = {}) {
  const calls: unknown[] = [], mails: any[] = [];
  const run = createSupplyInvitationsHandler({ db: { rpc: async (name, input) => { calls.push([name, input]); return { data: result.data ?? null, error: result.error ?? null }; } },
    resolveActor: async () => options.actor === null ? null : { id }, sendInvitation: async input => { mails.push(input); if (options.mail) throw options.mail; } });
  const post = async (body: unknown) => { const response = await run(new Request('http://local/api', { method: 'POST', body: JSON.stringify(body) })); return { status: response.status, body: await response.json() as any }; };
  return { calls, mails, post };
}
const waiting = { state: 'waiting', invitationId: id, email: 'magasin@example.invalid', title: 'Ciment', inviterName: 'Artisan Exemple' };

test('supply invitation: signed-in buyers only, strict body, no call on bad input', async () => {
  assert.equal((await handler({}, { actor: null }).post({ requestId: id })).status, 401);
  const bad = handler({});
  for (const body of [{}, { requestId: 'x' }, { requestId: id, email: '' }, { requestId: id, email: 4 }, { requestId: id, extra: true }, null]) assert.equal((await bad.post(body)).status, 400);
  assert.equal(bad.calls.length, 0);
});
test('supply invitation: e-mail sent once, and a failed one is never reported as sent', async () => {
  const good = handler({ data: waiting });
  assert.deepEqual((await good.post({ requestId: id, email: 'magasin@example.invalid' })).body, { data: { state: 'sent', sent: true } });
  assert.equal(good.mails.length, 1);
  assert.deepEqual((await handler({ data: waiting }, { mail: new Error('down') }).post({ requestId: id, email: 'magasin@example.invalid' })).body, { data: { state: 'sent', sent: false } });
  const link = handler({ data: { state: 'link', token: 'abc' } });
  assert.deepEqual((await link.post({ requestId: id })).body, { data: { state: 'link', token: 'abc' } }); assert.equal(link.mails.length, 0);
});
test('supply invitation: refusals are explained, an unknown error leaks nothing', async () => {
  assert.equal((await handler({ error: { hint: 'supply_invited', code: '23514' } }).post({ requestId: id })).status, 409);
  assert.equal((await handler({ error: { code: '42501' } }).post({ requestId: id })).status, 403);
  const unknown = await handler({ error: { message: 'secret detail' } }).post({ requestId: id });
  assert.equal(unknown.status, 503); assert.ok(!JSON.stringify(unknown.body).includes('secret'));
});
test('supply e-mail: the address stays after the hash and names are escaped', () => {
  const message = supplyInvitationMessage({ invitationId: id, to: 'magasin@example.invalid', inviterName: '<b>Artisan</b>', title: 'Ciment & fer' }, { from: 'D.A.O', publicUrl: 'https://dao.example', apiKey: 'x' } as any);
  assert.ok(message.text.includes('https://dao.example/auth/register#fournisseur=magasin%40example.invalid'));
  assert.ok(!message.html.includes('<b>Artisan</b>'));
});
test('supply notifications open the right screen on each side', () => {
  const target = '40000000-0000-4000-8000-000000000002';
  const href = (kind: string) => notificationHref(kind as NotificationKind, target, 'contractor', id);
  assert.equal(href('supply_sale_request'), `/app/fournisseur/demandes/${id}`); assert.equal(href('supply_sale_order'), `/app/fournisseur/commandes/${id}`);
  assert.equal(href('supply_buy_quote'), `/app/achats/${target}/demande/${id}`); assert.equal(href('supply_buy_payment'), `/app/achats/${target}/commande/${id}`);
  assert.equal(href('supply_sale_rental'), `/app/fournisseur/commandes/${id}`); assert.equal(href('supply_buy_rental'), `/app/achats/${target}/commande/${id}`);
  assert.equal(Object.keys(notificationTitles).filter(kind => kind.startsWith('supply_')).length, 12);
  assert.throws(() => notificationHref('supply_buy_quote' as NotificationKind, target, 'contractor'));
});

import { expect, test } from '@playwright/test';
import { createSendKey } from '../../lib/send-key';
import { tunisDay } from '../../lib/tunis-day';
import { signIn } from './support/signed-in';

test('#979 a retry keeps its key; new content or a confirmed send gets a new one', () => {
  const sendKey = createSendKey();
  const first = sendKey.for('Bonjour');
  expect(first).toMatch(/^[0-9a-f-]{36}$/);
  expect(sendKey.for('Bonjour')).toBe(first);
  const edited = sendKey.for('Bonjour à tous');
  expect(edited).not.toBe(first);
  sendKey.done();
  expect(sendKey.for('Bonjour à tous')).not.toBe(edited);
});

test('#979 the business day follows Tunisia, including between midnight and 1 a.m.', () => {
  expect(tunisDay(new Date('2026-12-28T23:30:00Z'))).toBe('2026-12-29');
  expect(tunisDay(new Date('2026-12-28T22:59:00Z'))).toBe('2026-12-28');
});

test('#979 connexion coupée pendant l’envoi : le second essai porte la même clé, le message suivant une autre', async ({ page }) => {
  const keys: string[] = [];
  await page.route('**/rest/v1/**', route => route.fulfill({ json: [] }));
  await page.route('**/api/**', route => route.fulfill({ status: 503, json: { error: 'indisponible' } }));
  await page.route(/\/api\/messages(\?|$)/, route => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: { data: [] } });
    keys.push(route.request().postDataJSON().idempotency_key);
    return keys.length === 1 ? route.abort('connectionreset') : route.fulfill({ json: { data: { id: 'm1' } } });
  });
  await signIn(page, 'client', 'Client Essai');
  await page.goto('/app/messages/20000000-0000-4000-8000-000000000001');
  const box = page.getByRole('textbox', { name: 'Votre message' }), send = page.getByRole('button', { name: 'Envoyer le message' });
  await box.fill('Bonjour'); await send.click();
  await expect(page.locator('section [role="alert"]')).toBeVisible();
  await expect(box).toHaveValue('Bonjour');
  await send.click();
  await expect(box).toHaveValue('');
  await expect.poll(() => keys.length).toBe(2);
  expect(keys[1]).toBe(keys[0]);
  await box.fill('Bonjour'); await send.click();
  await expect.poll(() => keys.length).toBe(3);
  expect(keys[2]).not.toBe(keys[0]);

  // D15 : une réponse perdue après création ou réponse ne doit pas produire
  // une seconde commande. La déduplication serveur est testée sur Supabase jetable.
  await test.step('Assistance : reprise de la création et de la réponse', async () => {
    const ticket = { id: '30000000-0000-4000-8000-000000000001', reference: 'AS-000001', subject: 'Incident recette',
      category: 'technical', status: 'waiting_staff', project_id: null, assignee_label: null,
      created_at: '2026-12-29T10:00:00Z', updated_at: '2026-12-29T10:00:00Z', last_message_at: '2026-12-29T10:00:00Z', unread_count: 0 };
    const creationKeys: string[] = [], replyKeys: string[] = [];
    let created = false;
    const messages = [{ id: 'm1', ticket_id: ticket.id, author_role: 'requester', author_label: 'Client', body: 'Incident de recette', created_at: ticket.created_at }];
    await page.route('**/api/support/tickets**', async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      if (path.endsWith('/read')) return route.fulfill({ json: { data: {} } });
      if (path.endsWith('/messages') && request.method() === 'POST') {
        const body = request.postDataJSON(); replyKeys.push(body.idempotency_key);
        if (replyKeys.length === 1) {
          messages.push({ ...messages[0], id: 'm2', body: body.body });
          return route.abort('connectionreset');
        }
        return route.fulfill({ json: { data: messages[1] } });
      }
      if (path === '/api/support/tickets' && request.method() === 'POST') {
        creationKeys.push(request.postDataJSON().idempotency_key);
        if (!created) { created = true; return route.abort('connectionreset'); }
        return route.fulfill({ json: { data: ticket } });
      }
      if (path === '/api/support/tickets') return route.fulfill({ json: { data: { items: created ? [ticket] : [], next_cursor: null, total: created ? 1 : 0 } } });
      return route.fulfill({ json: { data: { ticket, messages } } });
    });
    await page.goto('/app/messages?onglet=assistance');
    await page.getByRole('button', { name: 'Nouvelle demande' }).click();
    await page.getByLabel('Sujet', { exact: true }).fill(ticket.subject);
    await page.getByLabel('Catégorie').selectOption('technical');
    await page.getByLabel('Votre message').fill('Incident de recette');
    const create = page.getByRole('button', { name: 'Envoyer la demande' });
    await create.click();
    await expect(page.locator('form[aria-labelledby="new-request-title"]').getByRole('alert')).toBeVisible();
    await expect(page.getByLabel('Votre message')).toHaveValue('Incident de recette');
    await create.click();
    await expect(page.getByRole('heading', { name: ticket.subject })).toBeVisible();
    expect(creationKeys).toHaveLength(2); expect(creationKeys[1]).toBe(creationKeys[0]);
    const reply = page.getByLabel('Votre réponse'), sendReply = page.getByRole('button', { name: 'Envoyer la réponse' });
    await reply.fill('Détail de recette'); await sendReply.click();
    await expect(page.locator('form').filter({ has: reply }).getByRole('alert')).toBeVisible(); await expect(reply).toHaveValue('Détail de recette');
    await sendReply.click();
    await expect(page.getByText('Détail de recette', { exact: true })).toHaveCount(1);
    expect(replyKeys).toHaveLength(2); expect(replyKeys[1]).toBe(replyKeys[0]);
  });
});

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
});

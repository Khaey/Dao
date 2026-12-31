import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { test, expect } from './support/fixtures';
import { login } from './support/flow';

// Each action fails fast with an explicit reason (locator, obstruction) instead of consuming the whole test budget.
test.use({ actionTimeout: 20_000 });

// #1124 D15 : transmettre réellement le premier POST au serveur, puis perdre sa réponse côté navigateur.
// Le retry doit conserver la clé et ne pas créer un deuxième enregistrement.
async function loseFirstSuccessfulResponse(page: Page, pattern: RegExp) {
  const keys: string[] = [];
  let committed = false;
  await page.route(pattern, async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    keys.push(route.request().postDataJSON().idempotency_key);
    if (keys.length > 1) return route.continue();
    const response = await route.fetch();
    committed = response.ok();
    if (!committed) return route.fulfill({ response });
    await route.abort('failed');
  });
  return { keys, committed: () => committed };
}

// Real end-to-end path on the disposable Supabase stack: Client creates a support request, staff takes it,
// answers and resolves it, the Client reads the answer. No mock. Skipped while the support routes (#271) are absent.
test('Assistance réelle : demande Client, prise en charge staff, réponse lue par le Client', async ({ page, browser, e2eClient, e2eAdmin }) => {
  test.skip(!e2eClient || !e2eAdmin, 'E2E Supabase credentials are not available');
  test.setTimeout(180_000); // two signed-in sessions (Client, then Admin) on the shared CI stack
  const subject = `Demande E2E ${randomUUID().slice(0, 8)}`;
  const question = `Question réelle ${subject}`;
  const answer = `Réponse staff ${subject}`;

  await login(page, e2eClient!);
  await page.goto('/app/messages?onglet=assistance');
  const create = page.getByRole('button', { name: 'Nouvelle demande' });
  const notOpen = page.getByText(/pas encore ouverte/);
  await expect(create.or(notOpen)).toBeVisible();
  test.skip(await notOpen.isVisible(), 'Support routes are not deployed on this stack');

  await create.click();
  const form = page.getByRole('form', { name: 'Nouvelle demande à D.A.O.' });
  await form.getByLabel('Sujet').fill(subject);
  await form.getByLabel('Catégorie').selectOption('technical');
  await form.getByLabel('Votre message').fill(question);
  const createLoss = await loseFirstSuccessfulResponse(page, /\/api\/support\/tickets$/);
  await form.getByRole('button', { name: 'Envoyer la demande' }).click();
  await expect(form.getByRole('alert')).toContainText('momentanément indisponible');
  expect(createLoss.committed()).toBe(true);
  await expect(form.getByLabel('Sujet')).toHaveValue(subject);
  await expect(form.getByLabel('Votre message')).toHaveValue(question);
  await form.getByRole('button', { name: 'Envoyer la demande' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'envoyée' })).toBeVisible();
  await expect(page.getByText(question, { exact: true })).toBeVisible();
  expect(createLoss.keys).toHaveLength(2);
  expect(createLoss.keys[0]).toMatch(/^ui-/);
  expect(createLoss.keys[1]).toBe(createLoss.keys[0]);
  await expect(page.getByText(question, { exact: true })).toHaveCount(1);

  const staffContext = await browser.newContext({ viewport: page.viewportSize() ?? { width: 1440, height: 900 } });
  const staff = await staffContext.newPage();
  await login(staff, e2eAdmin!);
  await staff.goto('/app/notifications');
  await expect(staff.getByRole('heading', { name: 'Notifications d’assistance' })).toBeVisible();
  const staffAlert = staff.getByRole('list', { name: 'Notifications d’assistance' }).getByRole('listitem').filter({ hasText: subject });
  await expect(staffAlert).toContainText('Nouveau message');
  await staffAlert.getByRole('link', { name: /Consulter/ }).click();
  await expect(staff).toHaveURL(/\/app\/dao\/support\?ticket=/);
  await expect(staff.getByText(question, { exact: true })).toBeVisible();
  // The staff view never exposes project conversations, only this request.
  await staff.getByRole('button', { name: 'Me l’attribuer' }).click();
  await expect(staff.getByText(/^Attribuée à /)).toBeVisible();
  await staff.getByLabel('Votre réponse').fill(answer);
  const replyLoss = await loseFirstSuccessfulResponse(staff, /\/api\/support\/tickets\/[^/]+\/messages$/);
  await staff.getByRole('button', { name: 'Envoyer la réponse' }).click();
  await expect(staff.getByRole('alert').filter({ hasText: 'momentanément indisponible' })).toBeVisible();
  expect(replyLoss.committed()).toBe(true);
  await expect(staff.getByLabel('Votre réponse')).toHaveValue(answer);
  await staff.getByRole('button', { name: 'Envoyer la réponse' }).click();
  await expect(staff.getByText(answer, { exact: true })).toBeVisible();
  expect(replyLoss.keys).toHaveLength(2);
  expect(replyLoss.keys[0]).toMatch(/^ui-/);
  expect(replyLoss.keys[1]).toBe(replyLoss.keys[0]);
  // A staff reply moves the request to « waiting for the requester » on the server.
  await expect(staff.getByText(/^Attribuée à /).locator('xpath=../..').getByText('En attente du demandeur', { exact: true })).toBeVisible();
  const status = staff.getByRole('form', { name: 'Statut de la demande' });
  await status.getByLabel('Statut').selectOption('resolved');
  await status.getByLabel('Motif (visible par le demandeur)').fill('Question traitée en E2E.');
  await status.getByRole('button', { name: 'Mettre à jour' }).click();
  await expect(staff.getByText(/^Attribuée à /).locator('xpath=../..').getByText('Résolue', { exact: true })).toBeVisible();
  await staffContext.close();

  await page.goto('/app/messages?onglet=assistance');
  const row = page.getByRole('button', { name: new RegExp(subject) });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Résolue');
  await row.click();
  await expect(page.getByText(answer, { exact: true })).toHaveCount(1);
  await expect(page.getByText(question, { exact: true })).toHaveCount(1);
});

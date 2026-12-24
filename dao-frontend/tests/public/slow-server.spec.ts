import { expect, test } from '@playwright/test';

// Serveur saturé : les requêtes restent en attente. La connexion doit rendre la main avec un message clair.
test('la connexion rend la main quand le serveur ne répond pas', async ({ page }) => {
  await page.clock.install();
  await page.route('**/auth/v1/token**', () => { /* jamais de réponse */ });
  await page.goto('/auth/login');
  await page.getByLabel('Adresse e-mail').fill('client@example.test');
  await page.getByRole('textbox', { name: 'Mot de passe' }).fill('mot-de-passe');
  const asked = page.waitForRequest('**/auth/v1/token**');
  await page.getByRole('button', { name: /Se connecter/ }).click();
  await asked;
  await expect(page.getByRole('button', { name: 'Connexion…' })).toBeDisabled();
  await page.clock.runFor(16_000);
  await expect(page.locator('main').getByRole('alert')).toHaveText('Connexion impossible pour le moment. Vérifiez votre réseau, puis réessayez.');
  await expect(page.getByRole('button', { name: /Se connecter/ })).toBeEnabled();
});

test('le tableau de bord propose « Réessayer » et le badge non lu ne multiplie pas les lectures', async ({ page }) => {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const user = { id: '10000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'client@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const expires_at = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, exp: expires_at, role: 'authenticated' })}.c2lnbmF0dXJl`;
  await page.clock.install();
  let badgeReads = 0;
  await page.route('**/rest/v1/**', () => { /* base saturée */ });
  await page.route('**/rest/v1/user_roles**', route => route.fulfill({ json: [{ role: 'client' }] }));
  await page.route('**/rest/v1/profiles**', route => route.fulfill({ json: { display_name: 'Client', last_workspace: 'client' } }));
  await page.route('**/auth/v1/user**', route => route.fulfill({ json: user }));
  await page.route('**/auth/v1/token**', route => route.fulfill({ json: { access_token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at, user } }));
  await page.route('**/api/support/summary', route => route.fulfill({ json: { data: { unread: 1, open: 1 } } }));
  await page.route('**/api/notifications?**', route => { badgeReads += 1; return route.fulfill({ json: { data: { rows: [], workspace: 'client', unread_count: 2, next_cursor: null } } }); });
  await page.goto('/auth/login');
  await page.getByLabel('Adresse e-mail').fill(user.email);
  await page.getByRole('textbox', { name: 'Mot de passe' }).fill('mot-de-passe');
  await page.getByRole('button', { name: /Se connecter/ }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.locator('main [aria-busy="true"], [aria-busy="true"]').first()).toBeAttached();
  await expect(page.getByTestId('support-bell-count')).toHaveText('3');
  expect(badgeReads).toBe(1);
  await page.clock.runFor(16_000);
  await expect(page.getByRole('alert').filter({ hasText: 'Chargement impossible' }).getByRole('button', { name: 'Réessayer' })).toBeVisible();
});

import { expect, type Page } from '@playwright/test';

/** Session simulée : aucun compte ni Supabase réel. Les routes propres à un écran s'ajoutent avant l'appel. */
export async function signIn(page: Page, role: 'client' | 'contractor' | 'engineering' | 'supplier' | 'dao_reviewer' | 'dao_admin', name: string) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const user = { id: '10000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'essai@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const expires_at = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, exp: expires_at, role: 'authenticated' })}.c2lnbmF0dXJl`;
  await page.route('**/rest/v1/user_roles**', route => route.fulfill({ json: [{ role }] }));
  await page.route('**/rest/v1/profiles**', route => route.fulfill({ json: { display_name: name, last_workspace: role } }));
  await page.route('**/auth/v1/user**', route => route.fulfill({ json: user }));
  await page.route('**/auth/v1/token**', route => route.fulfill({ json: { access_token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at, user } }));
  await page.route('**/api/support/summary', route => route.fulfill({ json: { data: { unread: 0, open: 0 } } }));
  await page.goto('/auth/login');
  await page.getByLabel('Adresse e-mail').fill(user.email);
  await page.getByRole('textbox', { name: 'Mot de passe' }).fill('mot-de-passe');
  await page.getByRole('button', { name: /Se connecter/ }).click();
  await expect(page).toHaveURL(/\/app/);
}
export async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

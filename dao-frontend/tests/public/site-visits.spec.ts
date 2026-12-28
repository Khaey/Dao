import { expect, test } from '@playwright/test';
import { visitPage } from '../../lib/visit-page';
import { noSideScroll, signIn } from './support/signed-in';

// Écran « Visites » de l'Admin, API simulée. Le comptage et les droits sont couverts par site-visits.test.ts et site-visits-cases.mjs.
const day = (back: number) => new Date(Date.parse('2026-12-30T12:00:00Z') - back * 86_400_000).toISOString().slice(0, 10);
const account = (n: number, name: string, role: string, seen: string | null, confirmed = true) => ({ id: `u${n}`, name, email: `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@exemple.tn`, email_confirmed: confirmed, roles: [role], created_at: '2026-12-28T08:15:00Z', last_seen_at: seen });
const people: Array<[string, string]> = [['Leïla Exemple', 'client'], ['Plomberie Exemple', 'contractor'], ['Sami Exemple', 'client'], ['Électricité Exemple', 'contractor'], ['Nour Exemple', 'client'], ['Peinture Exemple', 'contractor'], ['Karim Exemple', 'client'], ['Toiture Exemple', 'contractor'], ['Inès Exemple', 'client'], ['Carrelage Exemple', 'contractor'], ['Admin Exemple', 'dao_admin'], ['Rania Exemple', 'client']];
const data = {
  today: day(0),
  days: Array.from({ length: 30 }, (_, n) => ({ day: day(n), visitors: [42, 57, 31, 0][n] ?? 0, views: [118, 164, 1090, 0][n] ?? 0, signups: [3, 5, 2, 0][n] ?? 0 })),
  pages: [{ page: 'accueil', views: 640 }, { page: 'simulateur', views: 402 }, { page: 'espace', views: 190 }, { page: 'inscription', views: 96 }, { page: 'professionnels', views: 44 }],
  accounts: people.map(([name, role], n) => account(n, name, role, n === 4 ? null : n < 4 ? `2026-12-30T0${9 - n}:20:00Z` : '2026-12-29T17:05:00Z', n !== 4)),
  accounts_today: 4, accounts_total: 12,
};

test('Admin : qui est venu, combien de visiteurs, jour par jour', async ({ page }) => {
  let broken = true;
  await page.route('**/api/**', route => route.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await page.route('**/api/dao/visits', route => broken ? route.fulfill({ status: 503, json: { error: 'Les visites sont momentanément indisponibles.' } }) : route.fulfill({ json: { data } }));
  await signIn(page, 'dao_admin', 'Admin');
  await page.goto('/app/dao/visits');
  await expect(page.getByRole('alert').filter({ hasText: 'momentanément indisponibles' })).toBeVisible();
  broken = false; await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.getByTestId('visits-visitors')).toHaveText('42');
  await expect(page.getByTestId('visits-seen')).toHaveText('4');
  const accounts = page.getByRole('grid', { name: 'Inscrits' });
  await expect(accounts.getByRole('row').filter({ hasText: 'Leïla Exemple' })).toContainText('Aujourd’hui, 10:20');
  await expect(accounts.getByRole('row').filter({ hasText: 'Nour Exemple' })).toContainText('E-mail à confirmer');
  await expect(accounts.getByText('Rania Exemple')).toHaveCount(0);
  await page.getByRole('button', { name: 'Voir les 12 derniers venus' }).click();
  await expect(accounts.getByText('Rania Exemple')).toBeVisible();
  await expect(page.getByRole('grid', { name: 'Visites par jour' }).locator('tbody tr')).toHaveCount(3);
  await noSideScroll(page);
});

test('comptage : jamais l’équipe D.A.O. ni un lien privé, et aucun signal d’un navigateur piloté', async ({ page }) => {
  expect(['/', '/simulateur', '/auth/register', '/app/projects/1', '/conditions'].map(visitPage)).toEqual(['accueil', 'simulateur', 'inscription', 'espace', 'autres']);
  expect(['/app/dao', '/app/dao/visits', '/invite/abc', '/rapport/abc', '/demo/runtime'].map(visitPage)).toEqual([null, null, null, null, null]);
  const signals: string[] = [];
  page.on('request', request => { if (request.url().endsWith('/api/public/visit')) signals.push(request.postData() ?? ''); });
  await page.goto('/conditions'); await page.waitForLoadState('networkidle');
  expect(signals).toEqual([]);
});

test('comptage : un visiteur ordinaire envoie le nom de la page, rien d’autre', async ({ page, context }) => {
  await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
  const signal = page.waitForRequest('**/api/public/visit');
  await page.goto('/conditions?nom=prive');
  expect((await signal).postData()).toBe('autres');
  expect(await context.cookies()).toEqual([]);
});

import { expect, test, type Page } from '@playwright/test';
import { SETTINGS_CATALOG } from '../../../dao-backend/src/settings/catalog';
import { settledElsewhere, topics } from '../../components/settings/topics';
import { noSideScroll, signIn } from './support/signed-in';

// Paramètres rangés par sujet : écrans avec API simulée. Les règles et les droits sont prouvés en base (settings-real).
const override = (key: string, value: unknown, extra: object = {}) => ({ id: '30000000-0000-4000-8000-000000000001', key, scope: 'global', workspace: null, user_id: null, project_id: null, target_label: null, value, locked: false, valid_until: null, live: true, reason: 'Décision du 5 novembre', mandate_id: null, created_at: '2026-11-05T09:00:00Z', ...extra });
async function openAdmin(page: Page, overrides: object[] = [override('takeoffs.client_validation', true)]) {
  const sent: any[] = [];
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  await page.route('**/rest/v1/rpc/admin_settings_overview', r => r.fulfill({ json: { catalog_version: 10, version: 1, overrides, trades: [], definitions: [] } }));
  await page.route('**/rest/v1/rpc/payment_holder_v1', r => r.fulfill({ json: { holder: null } }));
  await page.route('**/rest/v1/rpc/admin_setting_command', r => { sent.push(r.request().postDataJSON()); return r.fulfill({ json: { override_id: '30000000-0000-4000-8000-000000000009', version: 2 } }); });
  await page.route('**/api/**', r => r.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await signIn(page, 'dao_admin', 'Équipe D.A.O.');
  await page.goto('/app/dao/settings');
  await expect(page.getByRole('switch').first()).toBeVisible();
  return sent;
}
async function go(page: Page, name: string) {
  const nav = page.getByRole('navigation', { name: 'Rubriques des paramètres' });
  if (await nav.isVisible()) await nav.getByRole('button', { name, exact: true }).click(); else await page.getByLabel('Rubrique', { exact: true }).selectOption({ label: name });
}
async function shot(page: Page, name: string, full = true) {
  await noSideScroll(page); const dir = process.env.SETTINGS_SHOTS; if (!dir) return;
  await page.waitForTimeout(400); await page.screenshot({ path: `${dir}/${test.info().project.name}-${name}.png`, fullPage: full });
}

test('every setting has exactly one place', () => {
  const placed = topics.flatMap(topic => topic.groups.flatMap(group => group.keys));
  expect(new Set(placed).size).toBe(placed.length);
  expect([...placed, ...settledElsewhere].sort()).toEqual(SETTINGS_CATALOG.filter(d => d.family !== 'federated' && d.implemented).map(d => d.key).sort());
  expect(SETTINGS_CATALOG.filter(d => placed.includes(d.key) && !d.help).map(d => d.key)).toEqual([]);
});

test('the Admin finds, changes and undoes a setting', async ({ page }) => {
  const sent = await openAdmin(page);
  await shot(page, '1-creer');
  await page.getByRole('switch', { name: 'Assistant de création de chantier' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Enregistré.' })).toBeVisible();
  expect(sent[0]).toMatchObject({ p_action: 'set', p_input: { key: 'client.project_assistant', scope: 'global', value: false, expected_override_id: null } });
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect.poll(() => sent[1]).toMatchObject({ p_action: 'clear', p_input: { key: 'client.project_assistant', expected_override_id: '30000000-0000-4000-8000-000000000009' } });
  for (const [name, file] of [['Offres et devis', '2-offres'], ['Travaux', '3-travaux'], ['Paiement', '4-paiement'], ['Professionnels et avis', '5-professionnels'], ['Revenus de D.A.O.', '6-revenus']]) { await go(page, name); await expect(page.getByRole('heading', { level: 2, name })).toBeVisible(); await shot(page, file); }
  await page.getByLabel('Rechercher un réglage').fill('rappel'); await expect(page.getByText('Rappel avant une échéance')).toBeVisible(); await expect(page.getByText('Rappel avant la fin d’une assurance')).toBeVisible();
  await shot(page, '7-recherche');
  await page.getByLabel('Rechercher un réglage').fill(''); await page.getByRole('button', { name: /Modifiés/ }).click();
  await expect(page.getByRole('switch')).toHaveCount(1);
  await page.getByRole('button', { name: /Plus d’options/ }).click(); await expect(page.getByRole('dialog')).toContainText('Décision du 5 novembre'); await shot(page, '8-options', false);
});

test('a sensitive setting still asks why', async ({ page }) => {
  const sent = await openAdmin(page); await go(page, 'Contrats');
  await page.getByRole('switch', { name: 'Contrat après attribution' }).click();
  const dialog = page.getByRole('dialog'); await expect(dialog.getByRole('button', { name: 'Confirmer' })).toBeDisabled(); expect(sent).toHaveLength(0);
  await dialog.getByLabel('Motif (obligatoire)').fill('Essai de recette'); await shot(page, '9-motif', false);
  await dialog.getByRole('button', { name: 'Confirmer' }).click(); await expect.poll(() => sent[0]?.p_input.reason).toBe('Essai de recette');
});

const own = { client: ['Mes alertes', 'Mon compte'], contractor: ['Mon activité', 'Mes devis', 'Mes alertes', 'Mon compte'], engineering: ['Mon activité', 'Mes alertes', 'Mon compte'], dao_reviewer: ['Mon compte'] } as const;
for (const role of Object.keys(own) as Array<keyof typeof own>) test(`personal settings of ${role}`, async ({ page }) => {
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  for (const name of ['my_bid_counter_preference', 'my_market_prices_choice']) await page.route(`**/rest/v1/rpc/${name}`, r => r.fulfill({ json: true }));
  await page.route('**/rest/v1/rpc/subscription_menu_v1', r => r.fulfill({ json: role === 'contractor' }));
  await page.route('**/rest/v1/rpc/my_effective_settings', r => r.fulfill({ json: { settings: { 'bids.rfi': { value: true, state: 'available', source: 'default' } } } }));
  await page.route('**/api/**', r => r.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await signIn(page, role, 'Essai'); await page.goto('/app/settings');
  const main = page.getByRole('main'); for (const title of own[role]) await expect(main.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(main.getByRole('link', { name: /Alertes sur ce téléphone/ })).toHaveCount(role === 'dao_reviewer' ? 0 : 1);
  await expect(main.getByRole('switch')).toHaveCount(role === 'contractor' ? 2 : 0); await expect(main.getByRole('link', { name: /Mon abonnement/ })).toHaveCount(role === 'contractor' ? 1 : 0);
  await expect(page.getByText('Questions avant devis')).toBeHidden();
  await shot(page, `10-personnel-${role}`);
});

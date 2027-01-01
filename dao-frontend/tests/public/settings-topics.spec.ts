import { expect, test, type Page } from '@playwright/test';
import { SETTINGS_CATALOG } from '../../../dao-backend/src/settings/catalog';
import { settledElsewhere, topics } from '../../components/settings/topics';
import { openSettingsTopic } from '../settings-topic';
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
const go = openSettingsTopic;
async function shot(page: Page, name: string, full = true) {
  await noSideScroll(page); const dir = process.env.SETTINGS_SHOTS; if (!dir) return;
  await page.waitForTimeout(400); await page.screenshot({ path: `${dir}/${test.info().project.name}-${name}.png`, fullPage: full });
}

test('le carnet privé figure une seule fois dans la création de chantier', async ({ page }, info) => {
  await openAdmin(page);
  await go(page, 'Créer et publier');
  await expect(page.getByText('Suivi avec ses propres artisans', { exact: true })).toHaveCount(1);
  await expect(page.getByText('Suivi avec ses propres artisans', { exact: true })).toBeVisible();
  await noSideScroll(page);
  await page.screenshot({ path: info.outputPath('1114-reglage-carnet.png'), fullPage: true });
});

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

const own = { client: ['Mes nouveaux chantiers', 'Mes alertes', 'Mon compte'], contractor: ['Mon activité', 'Mes devis', 'Rempli d’avance', 'Mes alertes', 'Mon compte'], engineering: ['Mon activité', 'Mes missions', 'Mes alertes', 'Mon compte'],
  supplier: ['Mon activité', 'Mes alertes', 'Mon compte'], dao_reviewer: ['Mon compte'] } as const;
const start = { controller: 'me', daoOffice: false, contract: false, receptionRule: 'none', hideAmounts: false, account: null, priceTax: null, quoteDays: null, acceptsMissions: true, visitMillimes: null };
/** Son espace, avec des réponses simulées ; `sent` garde chaque choix envoyé, `state.fail` refuse le suivant. */
async function personal(page: Page, role: keyof typeof own) {
  const sent: any[] = [], state = { fail: false, now: { ...start } as Record<string, unknown> };
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  for (const name of ['my_bid_counter_preference', 'my_market_prices_choice']) await page.route(`**/rest/v1/rpc/${name}`, r => r.fulfill({ json: true }));
  await page.route('**/rest/v1/rpc/subscription_menu_v1', r => r.fulfill({ json: role === 'contractor' }));
  await page.route('**/rest/v1/rpc/my_effective_settings', r => r.fulfill({ json: { settings: { 'bids.rfi': { value: true, state: 'available', source: 'default' } } } }));
  await page.route('**/rest/v1/rpc/open_services_v1', r => r.fulfill({ json: { engineering: true, reviews: true } }));
  await page.route('**/rest/v1/rpc/my_supplier_profile_v1', r => r.fulfill({ json: { businessName: 'Essai', sells: true, rents: true, depots: [{ id: 'd1', name: 'Dépôt', address: null, sells: true, rents: true, zones: [{ id: 'z1', name: 'Tunis' }, { id: 'z2', name: 'Ariana' }] }] } }));
  await page.route('**/rest/v1/rpc/my_account_preferences_v1', r => r.fulfill({ json: state.now }));
  await page.route('**/rest/v1/rpc/update_my_account_preferences_v1', r => {
    if (state.fail) return r.fulfill({ status: 400, json: { code: '22023', message: 'refus' } });
    const input = r.request().postDataJSON().p_input; sent.push(input); state.now = { ...state.now, ...input }; return r.fulfill({ json: state.now });
  });
  await page.route('**/api/**', r => r.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await signIn(page, role, 'Essai'); await page.goto('/app/settings');
  return { sent, state, main: page.getByRole('main') };
}
for (const role of Object.keys(own) as Array<keyof typeof own>) test(`personal settings of ${role}`, async ({ page }) => {
  const { main } = await personal(page, role); for (const title of own[role]) await expect(main.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(main.getByRole('heading', { level: 2 })).toHaveCount(own[role].length);
  await expect(main.getByRole('link', { name: /Alertes sur ce téléphone/ })).toHaveCount(role === 'dao_reviewer' ? 0 : 1);
  await expect(main.getByRole('switch')).toHaveCount({ client: 2, contractor: 2, engineering: 1, supplier: 0, dao_reviewer: 0 }[role]); await expect(main.getByRole('link', { name: /Mon abonnement/ })).toHaveCount(role === 'contractor' ? 1 : 0);
  await expect(page.getByText('Questions avant devis')).toBeHidden();
  if (role === 'supplier') await expect(main.getByRole('link', { name: /Dépôts et zones.*Tunis, Ariana/ })).toBeVisible();
  await shot(page, `10-personnel-${role}`);
});

test('the Client sets new projects once, and a failure keeps the former choice', async ({ page }) => {
  const { sent, state, main } = await personal(page, 'client');
  const control = main.getByLabel('Qui contrôle les travaux'); await expect(control.locator('option')).toHaveText(['Moi-même', 'Un architecte']); await control.selectOption('architect'); await expect(control).toHaveValue('architect');
  await main.getByLabel('Procès-verbal de réception').selectOption('signed'); const contract = main.getByRole('switch', { name: 'Proposer un contrat écrit' }); await contract.click(); await expect(contract).toBeChecked();
  expect(sent).toEqual([{ controller: 'architect' }, { receptionRule: 'signed' }, { contract: true }]);
  state.fail = true; const amounts = main.getByRole('switch', { name: 'Cacher les montants dans les rapports' }); await amounts.click(); await expect(main.getByRole('alert')).toHaveText('Modification non enregistrée. Réessayez.'); await expect(amounts).not.toBeChecked();
});

test('the Artisan writes the bank account, tax and validity in advance', async ({ page }) => {
  const { sent, main } = await personal(page, 'contractor');
  await main.getByLabel('Mes prix sont').selectOption('ttc'); await main.getByLabel('Mes devis sont valables').selectOption('30');
  await main.getByRole('button', { name: /Mon compte bancaire/ }).click(); const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Titulaire du compte').fill('Sté Essai'); await dialog.getByLabel('RIB (20 chiffres)').fill('123'); await dialog.getByRole('button', { name: 'Enregistrer' }).click(); await expect(dialog.getByRole('alert')).toHaveText('Vérifiez le nom et les 20 chiffres du RIB.');
  await dialog.getByLabel('RIB (20 chiffres)').fill('10 006 0351835984788 31'); await shot(page, '11-rib', false); await dialog.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(dialog).toBeHidden(); await expect(main.getByRole('button', { name: /Mon compte bancaire/ })).toContainText('8831');
  expect(sent).toEqual([{ priceTax: 'ttc' }, { quoteDays: 30 }, { account: { holder: 'Sté Essai', rib: '10006035183598478831' } }]);
  await main.getByLabel('Mes prix sont').selectOption(''); await expect.poll(() => sent.at(-1)).toEqual({ priceTax: null });
});

test('the Architecte pauses new missions and writes a visit price', async ({ page }) => {
  const { sent, main } = await personal(page, 'engineering');
  await main.getByRole('switch', { name: 'Accepter de nouvelles missions' }).click();
  await main.getByRole('button', { name: /Mon prix par visite/ }).click(); await page.getByRole('dialog').getByLabel('Prix d’une visite (TND)').fill('150'); await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(main.getByRole('button', { name: /Mon prix par visite/ })).toContainText('150 TND'); expect(sent).toEqual([{ acceptsMissions: false }, { visitMillimes: 150000 }]);
});

test('the usual visit price fills a control mission, and leaves a fixed price empty', async ({ page }) => {
  const { state } = await personal(page, 'engineering'); state.now = { ...state.now, visitMillimes: '150000' };
  await page.route('**/rest/v1/rpc/engineering_fees_v1', r => r.fulfill({ json: [{ mandateId: 'm1', projectId: 'p1', status: 'proposed', missions: ['control'], createdAt: '2026-12-01T00:00:00Z', site: 'Villa', name: 'Client', offer: null, payments: [] }] }));
  await page.goto('/app/engineering/price?mission=m1'); const price = page.getByLabel('Prix d’une visite (TND)'); await expect(price).toHaveValue('150');
  await page.getByText('Montant fixe', { exact: true }).click(); await expect(page.getByLabel('Montant total (TND)')).toHaveValue('');
  await page.getByText('Prix par visite', { exact: true }).click(); await expect(price).toHaveValue('150');
});

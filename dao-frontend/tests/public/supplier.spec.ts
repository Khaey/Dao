import { expect, test, type Page } from '@playwright/test';
import { noSideScroll, signIn } from './support/signed-in';

// #1088 — Fournisseur / Loueur : inscription quand l'Admin l'a ouverte, accueil et dossier. API simulée.
const zones = [['Ariana', 1], ['Ben Arous', 2], ['Tunis', 3], ['Zaghouan', 4]].map(([name_fr, n]) => ({ id: `30000000-0000-4000-8000-00000000000${n}`, name_fr }));
const depot = { id: '30000000-0000-4000-8000-0000000000d1', name: 'Dépôt La Marsa', address: null, sells: true, rents: true, zones: [{ id: zones[2].id, name: 'Tunis' }] };
const shop = { businessName: 'Matériaux Exemple', sells: true, rents: true, depots: [] as object[] };
async function supplier(page: Page, profile: typeof shop) {
  const sent: any[] = [];
  await page.route('**/rest/v1/**', r => r.fulfill({ json: [] }));
  await page.route('**/api/**', r => r.fulfill({ json: { data: { rows: [], unread_count: 0, next_cursor: null } } }));
  await page.route('**/rest/v1/governorates**', r => r.fulfill({ json: zones }));
  await page.route('**/rest/v1/rpc/my_supplier_profile_v1', r => r.fulfill({ json: profile }));
  await page.route('**/rest/v1/rpc/my_supplier_depot_v1', r => { sent.push(r.request().postDataJSON().p_input); return r.fulfill({ json: { ...profile, depots: [depot] } }); });
  await signIn(page, 'supplier', 'Vendeur');
  return sent;
}

for (const mode of ['closed', 'flag-error'] as const) {
  test(`un lien invité ne crée pas d’Auth quand l’inscription fournisseur est ${mode}`, async ({ page, isMobile }, testInfo) => {
    let signups = 0;
    await page.route('**/rest/v1/rpc/supplier_open_v1', route => mode === 'closed'
      ? route.fulfill({ json: false })
      : route.fulfill({ status: 500, json: { message: 'temporary failure' } }));
    await page.route('**/auth/v1/signup', route => { signups += 1; return route.fulfill({ json: { user: null, session: null } }); });
    await page.goto(`/auth/register#fournisseur=${'a'.repeat(40)}`);
    await expect(page.getByRole('status')).toContainText('Les inscriptions Fournisseur / Loueur ne sont pas ouvertes');
    await page.getByLabel('Nom complet').fill('Vendeur invité');
    await page.getByLabel('Adresse e-mail').fill('vendeur@exemple.invalid');
    await page.getByLabel('Mot de passe', { exact: true }).fill('Mot-de-passe-9');
    await page.getByLabel('Nom du magasin ou du dépôt').fill('Matériaux Exemple');
    const create = page.getByRole('button', { name: 'Créer mon compte' });
    await expect(create).toBeDisabled();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: testInfo.outputPath(`supplier-registration-closed-${mode}-${isMobile ? 'mobile-390' : 'pc-1440'}.png`), fullPage: true });
    await page.locator('form').evaluate(form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await expect(page.locator('form').getByRole('alert')).toContainText('Les inscriptions Fournisseur / Loueur ne sont pas ouvertes');
    expect(signups).toBe(0);
  });
}

test('un lien invité fournisseur reste utilisable quand l’Admin ouvre les inscriptions', async ({ page }) => {
  await page.route('**/rest/v1/rpc/supplier_open_v1', route => route.fulfill({ json: true }));
  await page.goto(`/auth/register#fournisseur=${'b'.repeat(40)}`);
  await page.getByLabel('Nom complet').fill('Vendeur invité');
  await page.getByLabel('Adresse e-mail').fill('vendeur@exemple.invalid');
  await page.getByLabel('Mot de passe', { exact: true }).fill('Mot-de-passe-9');
  await page.getByLabel('Nom du magasin ou du dépôt').fill('Matériaux Exemple');
  await expect(page.getByRole('button', { name: 'Créer mon compte' })).toBeEnabled();
});

test('inscription : la carte Fournisseur / Loueur apparaît seulement si elle est ouverte', async ({ page }) => {
  let open = false;
  await page.route('**/rest/v1/rpc/supplier_open_v1', r => r.fulfill({ json: open }));
  await page.goto('/auth/register');
  await expect(page.getByRole('radio')).toHaveCount(3);
  open = true; await page.reload();
  await expect(page.getByRole('radio')).toHaveCount(4);
  await page.getByLabel('Nom complet').fill('Vendeur');
  await page.getByLabel('Adresse e-mail').fill('vendeur@exemple.invalid');
  await page.getByLabel('Mot de passe', { exact: true }).fill('Mot-de-passe-9');
  await page.getByRole('radio', { name: /Fournisseur \/ Loueur/ }).check();
  const create = page.getByRole('button', { name: 'Créer mon compte' });
  await expect(create).toBeDisabled();
  await page.getByLabel('Nom du magasin ou du dépôt').fill('Matériaux Exemple');
  await expect(create).toBeEnabled();
  await page.getByRole('checkbox', { name: 'Vente' }).uncheck(); await page.getByRole('checkbox', { name: 'Location' }).uncheck();
  await expect(create).toBeDisabled();
});

for (const viewport of [{ width: 1520, height: 737 }, { width: 1366, height: 650 }, { width: 390, height: 844 }]) {
  test(`inscription à quatre comptes : action visible sur ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.route('**/rest/v1/rpc/supplier_open_v1', r => r.fulfill({ json: true }));
    await page.setViewportSize(viewport); await page.goto('/auth/register');
    const create = page.getByRole('button', { name: 'Créer mon compte' });
    for (const type of [/^Client/, /Artisan \/ Entreprise/, /Architecte \/ Bureau d’études/, /Fournisseur \/ Loueur/]) {
      await page.getByRole('radio', { name: type }).check();
      await expect(create).toBeInViewport();
      const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(horizontalOverflow).toBeLessThanOrEqual(0);
      if (viewport.width >= 640) {
        const verticalOverflow = await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight);
        expect(verticalOverflow).toBeLessThanOrEqual(0);
      }
    }
    if (process.env.SUPPLIER_SHOTS) await page.screenshot({ path: `${process.env.SUPPLIER_SHOTS}/inscription-${viewport.width}.png` });
  });
}

test('le Fournisseur ajoute son premier dépôt et ses zones, sans voir de chantiers', async ({ page }) => {
  const sent = await supplier(page, shop); const shots = process.env.SUPPLIER_SHOTS, name = test.info().project.name;
  await page.goto('/app');
  await expect(page.getByRole('heading', { name: 'Ajoutez votre premier dépôt' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Mes chantiers' })).toHaveCount(0); await noSideScroll(page);
  if (shots) await page.screenshot({ path: `${shots}/accueil-${name}.png` });
  await page.getByRole('link', { name: 'Ajouter un dépôt' }).click();
  await page.getByRole('button', { name: 'Ajouter un dépôt' }).click();
  const dialog = page.getByRole('dialog'), save = dialog.getByRole('button', { name: 'Enregistrer' });
  await dialog.getByLabel('Nom du dépôt').fill('Dépôt La Marsa'); await expect(save).toBeDisabled();
  await dialog.getByRole('checkbox', { name: 'Tunis' }).check();
  if (shots) await page.screenshot({ path: `${shots}/depot-${name}.png` });
  await save.click();
  await expect(page.getByText('Livre à : Tunis')).toBeVisible(); await expect(dialog).toHaveCount(0); await noSideScroll(page);
  expect(sent).toEqual([{ name: 'Dépôt La Marsa', address: '', activities: ['sale', 'rent'], zones: [zones[2].id] }]);
  if (shots) await page.screenshot({ path: `${shots}/dossier-${name}.png` });
});

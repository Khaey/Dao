import { randomBytes } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';

// Installation neuve : migrations + données de lancement + premier Admin, sans aucun seed ni compte de test préparé.
const mail = process.env.DAO_MAIL_URL!, api = process.env.DAO_SUPABASE_URL!, publishable = process.env.DAO_PUBLISHABLE_KEY!, secret = process.env.DAO_SUPABASE_SECRET_KEY!;
for (const url of [mail, api]) if (!/^http:\/\/127\.0\.0\.1:/.test(url ?? '')) throw new Error('Recette réservée à une installation jetable locale');
const password = () => `Rec-${randomBytes(8).toString('hex')}`;
const address = (name: string) => `${name}-${randomBytes(4).toString('hex')}@dao.test`;
const capture = async (page: Page, name: string) => {
  if (process.env.DAO_RECETTE_DIR) await page.screenshot({ path: `${process.env.DAO_RECETTE_DIR}/${test.info().project.name}-${name}.png`, fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `défilement horizontal sur ${name}`).toBeLessThanOrEqual(0);
};

async function mailLink(to: string, subject: RegExp) {
  let link = '';
  await expect.poll(async () => {
    const found = await (await fetch(`${mail}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json();
    const message = found.messages?.find((m: any) => subject.test(m.Subject));
    if (!message) return false;
    const { HTML } = await (await fetch(`${mail}/api/v1/message/${message.ID}`)).json();
    link = /href="([^"]*\/auth\/v1\/verify[^"]*)"/.exec(HTML)?.[1].replaceAll('&amp;', '&') ?? '';
    return Boolean(link);
  }, { timeout: 20_000 }).toBe(true);
  return link;
}
async function register(page: Page, kind: 'client' | 'contractor', email: string, secretWord: string) {
  await page.goto('/auth/register');
  await page.getByLabel('Nom complet').fill('Personne de recette');
  await page.getByRole('radio', { name: kind === 'client' ? /Client/ : /Artisan/ }).check();
  if (kind === 'contractor') await page.getByLabel('Nom de l’activité ou de l’entreprise').fill('Atelier de recette');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe').fill(secretWord);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Confirmez votre adresse' })).toBeVisible();
}
async function login(page: Page, email: string, secretWord: string) {
  await page.goto('/auth/login');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(secretWord);
  await page.getByRole('button', { name: /^Se connecter/ }).click();
}

test('client : inscription, lien reçu par e-mail, espace ouvert et premier chantier', async ({ page }) => {
  const email = address('client'), word = password();
  await register(page, 'client', email, word);
  await capture(page, 'inscription-a-confirmer');
  // Avant confirmation, la connexion est refusée avec une explication.
  await login(page, email, word);
  await expect(page.getByRole('alert').filter({ hasText: 'pas encore confirmée' })).toBeVisible();
  await page.goto(await mailLink(email, /Confirmez/));
  await expect(page).toHaveURL(/\/app$/, { timeout: 20_000 });
  await capture(page, 'client-accueil');
  await page.goto('/app/projects/new');
  await page.getByRole('button', { name: 'Je cherche des professionnels' }).click();
  await page.getByLabel('Titre du projet').fill('Rénovation de recette');
  await page.getByLabel('Type de projet').selectOption('renovation');
  await page.getByRole('button', { name: 'Continuer' }).click();
  // Le référentiel territorial complet est servi, jusqu'à la localité.
  await expect(page.getByLabel('Gouvernorat').locator('option')).toHaveCount(25);
  await page.getByLabel('Gouvernorat').selectOption({ label: 'Sousse' });
  await expect.poll(() => page.getByLabel('Délégation').locator('option').count()).toBeGreaterThan(10);
  await page.getByLabel('Délégation').selectOption({ index: 1 });
  await expect.poll(() => page.getByLabel('Localité').locator('option').count()).toBeGreaterThan(2);
  const locality = await page.getByLabel('Localité').locator('option').nth(1).innerText();
  await page.getByLabel('Localité').selectOption({ index: 1 });
  await capture(page, 'client-localisation');
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByLabel('Budget indicatif (TND)').fill('150000');
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: 'Créer le projet' }).click();
  await expect(page).toHaveURL(/\/app\/projects\/(?!new)[^/?#]+/);
  await expect(page.getByRole('heading', { name: 'Rénovation de recette' }).first()).toBeVisible();
  await capture(page, 'client-chantier');
  await page.goto('/app/projects');
  await expect(page.getByText(locality).filter({ visible: true }).first()).toBeVisible();
});

test('artisan : lien ouvert sur un autre appareil, puis connexion par mot de passe', async ({ page, browser }) => {
  const email = address('artisan'), word = password();
  await register(page, 'contractor', email, word);
  const other = await (await browser.newContext()).newPage();
  await other.goto(await mailLink(email, /Confirmez/));
  await expect(other.getByText('Votre adresse e-mail est confirmée')).toBeVisible();
  await login(page, email, word);
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole('heading', { name: 'Mes chantiers clients', level: 2 })).toBeVisible();
  await capture(page, 'artisan-accueil');
});

test('mot de passe oublié : lien, nouveau mot de passe, ancien refusé', async ({ page }) => {
  const email = address('oubli'), old = password(), next = password();
  const created = await fetch(`${api}/auth/v1/admin/users`, { method: 'POST', headers: { apikey: secret, Authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: old, email_confirm: true }) });
  expect(created.ok).toBe(true);
  await page.goto('/auth/forgot-password');
  await page.getByLabel('Adresse email').fill(email);
  await page.getByRole('button', { name: /Envoyer le lien/ }).click();
  await expect(page.getByRole('status')).toContainText('vous recevrez un email');
  await page.goto(await mailLink(email, /initialisation/));
  await page.getByLabel('Nouveau mot de passe', { exact: true }).fill(next);
  await page.getByLabel('Confirmer le mot de passe').fill(next);
  await page.getByRole('button', { name: /Enregistrer/ }).click();
  await expect(page.getByRole('status')).toContainText('mis à jour');
  await login(page, email, old);
  await expect(page.getByRole('alert').filter({ hasText: 'incorrect' })).toBeVisible();
  await login(page, email, next);
  await expect(page).toHaveURL(/\/app/);
});

test('administration : le premier Admin entre et voit le barème', async ({ page }) => {
  await login(page, process.env.DAO_ADMIN_EMAIL!, process.env.DAO_ADMIN_PASSWORD!);
  await expect(page).toHaveURL(/\/app\/dao/, { timeout: 20_000 });
  await page.goto('/app/dao/simulator');
  await expect(page.getByRole('heading', { name: /Barème/ }).first()).toBeVisible();
  await capture(page, 'admin-bareme');
});

for (const project of ['Construire ma maison', 'Rénover mon logement', 'Construire un bâtiment', 'Autre construction']) {
  test(`simulateur sur base neuve : « ${project} » finit par un prix`, async ({ page }) => {
    await page.goto('/simulateur');
    await page.getByRole('button', { name: new RegExp(project) }).click();
    const report = page.getByText('Estimation indicative', { exact: true });
    for (let step = 0; step < 12 && !(await report.isVisible()); step++) {
      const skip = page.getByRole('button', { name: 'Voir le rapport tout de suite' });
      if (await skip.isVisible()) { await skip.click(); await expect(report).toBeVisible(); break; }
      const title = await page.getByRole('heading', { level: 1 }).innerText();
      if (/dimensions/.test(title)) {
        for (const row of await page.locator('main div:has(> div > button[aria-pressed])').all()) await row.getByRole('button', { name: /^\d+ (m²|m|ml)$/ }).first().click({ timeout: 1000 }).catch(() => {});
      } else await page.locator('main button[aria-pressed]').first().click();
      const next = page.getByRole('button', { name: 'Continuer' });
      if (await next.isVisible().catch(() => false) && await next.isEnabled() && await page.getByRole('heading', { level: 1 }).innerText() === title) await next.click();
      await page.waitForTimeout(400);
    }
    await expect(report).toBeVisible();
    await expect(report.locator('xpath=following-sibling::p[1]')).toContainText(/\d.*TND/);
    await capture(page, `simulateur-${project.split(' ')[1]}`);
  });
}

test('vitrine, démonstration et pages légales', async ({ page }) => {
  for (const [path, name] of [['/', 'accueil'], ['/demo', 'demo'], ['/mentions-legales', 'mentions-legales'], ['/conditions', 'conditions'], ['/confidentialite', 'confidentialite'], ['/auth/register', 'inscription']] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await capture(page, name);
  }
  // Une page privée sans session renvoie à la connexion.
  await page.goto('/app/projects');
  await expect(page).toHaveURL(/\/auth\/login/);
});

test('API : un visiteur anonyme ne lit que le public', async ({ page }) => {
  await page.goto('/');
  const read = async (table: string) => (await (await fetch(`${api}/rest/v1/${table}?select=*&limit=5`, { headers: { apikey: publishable } })).json());
  for (const table of ['projects', 'profiles', 'user_roles', 'bids', 'documents']) {
    const rows = await read(table);
    expect(Array.isArray(rows) ? rows.length : 0, table).toBe(0);
  }
  expect((await read('governorates')).length).toBe(5);
});

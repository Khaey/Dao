import { test, expect } from '@playwright/test';

// Page publique d'inscription : chaque champ a un libellé visible et le bon autocomplete.

test('inscription : libellés et autocomplete de chaque champ', async ({ page }) => {
  await page.goto('/auth/register');
  await page.getByRole('radio', { name: /Artisan \/ Entreprise/ }).check();
  const fields: Array<[string, string]> = [
    ['Nom complet', 'name'],
    ['Nom de l’activité ou de l’entreprise', 'organization'],
    ['Adresse e-mail', 'email'],
    ['Téléphone (facultatif)', 'tel'],
    ['Mot de passe', 'new-password'],
  ];
  for (const [label, autocomplete] of fields) {
    await expect(page.getByLabel(label, { exact: true })).toHaveAttribute('autocomplete', autocomplete);
  }
  await expect(page.getByRole('link', { name: 'Se connecter' })).toHaveAttribute('href', '/auth/login');
});

test('inscription : l’architecte coche au moins une activité, le cabinet reste facultatif', async ({ page }) => {
  await page.goto('/auth/register');
  await page.getByLabel('Nom complet').fill('Architecte');
  await page.getByLabel('Adresse e-mail').fill('architecte@exemple.invalid');
  await page.getByLabel('Mot de passe', { exact: true }).fill('Mot-de-passe-9');
  await page.getByRole('radio', { name: /Architecte \/ Bureau d’études/ }).check();
  const create = page.getByRole('button', { name: 'Créer mon compte' });
  await expect(page.getByLabel('Cabinet ou bureau (facultatif)')).toBeVisible();
  await expect(create).toBeEnabled();
  await page.getByRole('checkbox', { name: 'Plans et études' }).uncheck();
  await expect(create).toBeEnabled();
  await page.getByRole('checkbox', { name: 'Contrôle des travaux' }).uncheck();
  await expect(create).toBeDisabled();
});

test('inscription : le lien d’une mission remplit l’adresse et choisit Architecte', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/auth/register#mission=' + encodeURIComponent('atelier+tunis@exemple.invalid'));
  const email = page.getByLabel('Adresse e-mail');
  await expect(email).toHaveValue('atelier+tunis@exemple.invalid');
  await expect(email).not.toBeEditable();
  await expect(page.getByRole('radio', { name: /Architecte \/ Bureau d’études/ })).toBeChecked();
});

test('inscription : mobile sans défilement horizontal', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/auth/register');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

// 1520×737 : écran 1920×1080 avec l'échelle Windows à 125 % ; 1366×650 : petit portable ;
// 390×664 et 360×640 : téléphones avec les barres du navigateur affichées.
for (const viewport of [{ width: 1520, height: 737 }, { width: 1366, height: 650 }, { width: 390, height: 664 }, { width: 360, height: 640 }]) {
  test(`inscription : action de création accessible sur ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/auth/register');
    const create = page.getByRole('button', { name: 'Créer mon compte' });
    for (const type of [/^Client/, /Artisan \/ Entreprise/, /Architecte \/ Bureau d’études/]) {
      await page.getByRole('radio', { name: type }).check();
      await expect(create).toBeInViewport();
      const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(horizontalOverflow).toBeLessThanOrEqual(0);
      if (viewport.width >= 640) {
        const verticalOverflow = await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight);
        expect(verticalOverflow).toBeLessThanOrEqual(0);
      } else {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await expect(page.getByRole('link', { name: 'Se connecter' })).toBeInViewport({ ratio: 1 });
        await expect(create).toBeInViewport();
        await page.evaluate(() => window.scrollTo(0, 0));
      }
    }
  });
}

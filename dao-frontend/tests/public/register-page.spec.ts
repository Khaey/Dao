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

test('inscription : mobile sans défilement horizontal', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/auth/register');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

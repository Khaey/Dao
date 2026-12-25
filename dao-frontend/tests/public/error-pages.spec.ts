import { expect, test } from '@playwright/test';

// Pages de secours : en français et au thème, jamais l'écran blanc en anglais de Next.js.
test('adresse inconnue : page introuvable en français avec un retour', async ({ page }) => {
  const response = await page.goto('/page-qui-n-existe-pas');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'Page introuvable' })).toBeVisible();
  await expect(page.getByText('This page could not be found')).toHaveCount(0);
  await page.getByRole('link', { name: 'Retour à l’accueil' }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('nouveau mot de passe sans lien valide : les deux liens sont sur des lignes séparées', async ({ page }) => {
  await page.goto('/auth/reset-password');
  const renew = await page.getByRole('link', { name: 'Demander un nouveau lien' }).boundingBox();
  const back = await page.getByRole('link', { name: 'Retour à la connexion' }).boundingBox();
  expect(back!.y).toBeGreaterThanOrEqual(renew!.y + renew!.height);
});
